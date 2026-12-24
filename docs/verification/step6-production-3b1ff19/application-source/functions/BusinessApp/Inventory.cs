using System.Globalization;
using System.Text.Json.Nodes;
using Npgsql;

namespace BusinessApp;

using Row = Dictionary<string, object?>;

/// <summary>Inventory business functions (業務管理アプリ-在庫管理.md). Each one changes its Tables in one transaction; the product Row is locked first.</summary>
public sealed class InventoryApi(Mutator mutator, IConfiguration configuration)
{
	private static readonly string[] Usable = ["buyed", "reserved"];

	public void Map(RouteGroupBuilder api)
	{
		var inventory = api.MapGroup("/inventory").RequireAuthorization("Authenticated");
		Post("/products", "product.create", "insert", "stock_config", CreateProductAsync, "Manager", "product_id", "name", "details", "individual_tracking", "audit_archive");
		Post("/products/{id}/tracking", "product.tracking", "update", "stock_config", TrackingAsync, "Manager", "individual_tracking");
		Post("/purchases", "purchase", "insert", "purchase", PurchaseAsync, null, "stock_config", "quantity");
		Post("/purchases/{id}/receive", "receive", "update", "purchase", ReceiveAsync, null);
		Post("/sales", "sale", "insert", "sales", (m, _, body) => UseAsync(m, body, sale: true), null, "stock_config", "quantity", "items");
		Post("/maintenance", "maintenance", "insert", "maintenance", (m, _, body) => UseAsync(m, body, sale: false), null, "stock_config", "quantity", "items", "bringout_user", "note");
		Post("/reservations", "reserve", "update", "trade_unique_item", (m, _, body) => ReserveAsync(m, body, "buyed", "reserved"), null, "stock_config", "items");
		Post("/reservations/release", "release", "update", "trade_unique_item", (m, _, body) => ReserveAsync(m, body, "reserved", "buyed"), null, "stock_config", "items");
		Post("/verifications", "verification.request", "insert", "stocks_verification", RequestAsync, null, "stock_config", "location", "current", "requested_lost_items", "await_lost_items");
		Post("/verifications/{id}/decision", "verification.decision", "update", "stocks_verification", DecideAsync, "Manager", "decision");
		Post("/cleanup", "cleanup", "delete", "trade_unique_item", (m, _, _) => CleanupAsync(m), "Admin");
		inventory.MapPatch("/products/{id}", (HttpContext context, string id) => RunAsync(context, id, "PATCH", "/products/{id}", "product.update", "update", "stock_config", UpdateProductAsync, ["name", "details", "audit_archive"])).RequireAuthorization("Manager");

		void Post(string path, string name, string action, string table, Func<Mutation, Guid, JsonObject, Task<Outcome>> work, string? policy, params string[] keys)
		{
			var endpoint = path.Contains("{id}")
				? inventory.MapPost(path, (HttpContext context, string id) => RunAsync(context, id, "POST", path, name, action, table, work, keys))
				: inventory.MapPost(path, (Delegate)((HttpContext context) => RunAsync(context, null, "POST", path, name, action, table, work, keys)));
			if (policy is not null) { endpoint.RequireAuthorization(policy); }
		}
	}

	private async Task<IResult> RunAsync(HttpContext context, string? id, string method, string path, string name, string action, string table, Func<Mutation, Guid, JsonObject, Task<Outcome>> work, string[] keys)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, keys);
		var target = id is null ? (Guid?)null : BusinessModule.Id(id);
		return await mutator.RunAsync(CurrentUser.Of(context), new($"inventory.{name}", action, method, $"/api/inventory{path}", RegistryIds.Tables[table].Table, target, body), mutation => work(mutation, target ?? Guid.Empty, body));
	}

	private static Outcome Done(Mutation mutation, Guid uuid, int status = 200, object? items = null) =>
		new(status, items is null ? new { mutation_uuid = mutation.Uuid, uuid } : new { mutation_uuid = mutation.Uuid, uuid, items }, uuid);

	// ---- shared ----

	/// <summary>Locks the product Row: the functions of one product run one after another.</summary>
	private static async Task<Row> LockAsync(Mutation mutation, Guid product)
	{
		var row = await mutation.Db.GetAsync(mutation.Registry.App("stock_config"), product, forUpdate: true) ?? throw AppException.NotFound();
		return (string)row["current_status"]! == "deleted" ? throw AppException.Deleted() : row;
	}

	private static bool Tracked(Row product) => (bool)product["individual_tracking"]!;
	private static double Current(Row product) => (double)product["current"]!;

	private static async Task SetCurrentAsync(Mutation mutation, Row product, double current)
	{
		if (current < 0) { throw Insufficient(); }
		await mutation.UpdateItemAsync("stock_config", product, new Row { ["current"] = current });
		if (!Tracked(product)) { return; }
		var items = mutation.Registry.App("trade_unique_item");
		var count = await mutation.Db.ScalarAsync<long>($"SELECT count(*) FROM {items} WHERE {items["stock_config"]} = $1 AND {items["status"]} = ANY($2)", product["uuid"], Usable);
		if (count != current) { throw new InvalidOperationException($"Stock of product {product["uuid"]}: current {current} is not the number of items {count}."); }
	}

	private static AppException Insufficient() => new(409, "insufficient_stock", "The stock is not sufficient for this quantity.");

	private static double Quantity(JsonObject body, bool tracked)
	{
		var quantity = Input.Number(body, "quantity");
		if (quantity <= 0) { throw AppException.Field("quantity", "Must be greater than 0."); }
		return tracked && (quantity != Math.Floor(quantity) || quantity > int.MaxValue) ? throw AppException.Field("quantity", "Must be a whole number for an individually tracked product.") : quantity;
	}

	/// <summary>Items by uuid, locked in uuid order.</summary>
	private static async Task<List<Row>> ItemsAsync(Mutation mutation, Guid[] uuids) =>
		uuids.Length == 0 ? [] : await mutation.Db.SelectAsync(mutation.Registry.App("trade_unique_item"), "WHERE uuid = ANY($1) ORDER BY uuid FOR UPDATE", uuids);

	/// <summary>Usable items by buying_date, then uuid (FIFO).</summary>
	private static async Task<List<Guid>> FifoAsync(Mutation mutation, Row product, Guid[] except, int count)
	{
		var items = mutation.Registry.App("trade_unique_item");
		var rows = await mutation.Db.RowsAsync($"SELECT uuid FROM {items} WHERE {items["stock_config"]} = $1 AND {items["status"]} = ANY($2) AND NOT (uuid = ANY($3)) ORDER BY {items["buying_date"]}, uuid LIMIT {count} FOR UPDATE", product["uuid"], Usable, except);
		return rows.Count < count ? throw Insufficient() : rows.Select(r => (Guid)r[0]!).ToList();
	}

	private static async Task SetItemsAsync(Mutation mutation, IEnumerable<Guid> uuids, Row values)
	{
		var items = mutation.Registry.App("trade_unique_item");
		foreach (var uuid in uuids) { await mutation.Db.UpdateAsync(items, uuid, values); }
	}

	private static async Task<Guid[]> IssueAsync(Mutation mutation, Row product, int count, Row values)
	{
		var issued = new Guid[count];
		for (var i = 0; i < count; i++) { issued[i] = await mutation.InsertAsync("trade_unique_item", new Row(values) { ["product_id"] = product["product_id"], ["stock_config"] = product["uuid"] }); }
		return issued;
	}

	/// <summary>Unknown, duplicate or foreign items are invalid input (400).</summary>
	private static async Task<List<Row>> SelectionAsync(Mutation mutation, Row product, string field, Guid[] uuids)
	{
		if (uuids.Distinct().Count() != uuids.Length) { throw AppException.Field(field, "An item is listed twice."); }
		var items = await ItemsAsync(mutation, uuids);
		return items.Count != uuids.Length || items.Any(i => !Equals(i["stock_config"], product["uuid"])) ? throw AppException.Field(field, "Every item must exist and belong to the product.") : items;
	}

	// ---- products ----

	private static async Task<Outcome> CreateProductAsync(Mutation mutation, Guid _, JsonObject body)
	{
		var errors = new[] { "product_id", "name" }.Where(f => string.IsNullOrWhiteSpace(Input.OptionalText(body, f))).ToDictionary(f => f, _ => new[] { "A value is required." });
		foreach (var field in new[] { "individual_tracking", "audit_archive" }) { if (Input.OptionalBool(body, field) is null) { errors[field] = ["A value is required."]; } }
		if (errors.Count > 0) { throw AppException.Validation(errors); }
		var uuid = await mutation.InsertAsync("stock_config", new Row
		{
			["product_id"] = Input.Text(body, "product_id"), ["name"] = Input.Text(body, "name"), ["details"] = body["details"]?.ToJsonString(), ["current"] = 0d,
			["individual_tracking"] = Input.Bool(body, "individual_tracking"), ["audit_archive"] = Input.Bool(body, "audit_archive"), ["current_status"] = "active",
		});
		return Done(mutation, uuid, 201);
	}

	private static async Task<Outcome> UpdateProductAsync(Mutation mutation, Guid id, JsonObject body)
	{
		var product = await LockAsync(mutation, id);
		var values = new Row();
		if (body.ContainsKey("name")) { values["name"] = Input.OptionalText(body, "name") is { } name && !string.IsNullOrWhiteSpace(name) ? name : throw AppException.Field("name", "A value is required."); }
		if (body.ContainsKey("details")) { values["details"] = body["details"]?.ToJsonString(); }
		if (body.ContainsKey("audit_archive")) { values["audit_archive"] = Input.Bool(body, "audit_archive"); }
		await mutation.UpdateItemAsync("stock_config", product, values);
		return Done(mutation, id);
	}

	private static async Task<Outcome> TrackingAsync(Mutation mutation, Guid id, JsonObject body)
	{
		var tracking = Input.Bool(body, "individual_tracking");
		var product = await LockAsync(mutation, id);
		if (tracking != Tracked(product))
		{
			var items = mutation.Registry.App("trade_unique_item");
			var open = await mutation.Db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {items} WHERE {items["stock_config"]} = $1 AND {items["status"]} = ANY($2))", id, new[] { "await stock", "buyed", "reserved" });
			if (Current(product) != 0 || open) { throw new AppException(409, "management_mode_locked", "The management mode can only be changed without stock and without open items."); }
			await mutation.UpdateItemAsync("stock_config", product, new Row { ["individual_tracking"] = tracking });
		}
		return Done(mutation, id);
	}

	// ---- purchase ----

	private static async Task<Outcome> PurchaseAsync(Mutation mutation, Guid _, JsonObject body)
	{
		var product = await LockAsync(mutation, Input.Uuid(body, "stock_config"));
		var quantity = Quantity(body, Tracked(product));
		var uuid = await mutation.InsertAsync("purchase", new Row
		{
			["product_id"] = product["product_id"], ["stock_config"] = product["uuid"], ["quantity"] = quantity, ["ordered_by"] = mutation.User.Uuid, ["ordered_at"] = await mutation.Db.NowAsync(),
		});
		if (!Tracked(product)) { return Done(mutation, uuid, 201); }
		var items = await IssueAsync(mutation, product, (int)quantity, new Row { ["status"] = "await stock", ["purchase"] = uuid });
		await mutation.Db.UpdateAsync(mutation.Registry.App("purchase"), uuid, new Row { ["items"] = items });
		return Done(mutation, uuid, 201, items);
	}

	private static async Task<Outcome> ReceiveAsync(Mutation mutation, Guid id, JsonObject _)
	{
		var purchases = mutation.Registry.App("purchase");
		var found = await mutation.Db.GetAsync(purchases, id) ?? throw AppException.NotFound();
		var product = await LockAsync(mutation, (Guid)found["stock_config"]!);
		var purchase = (await mutation.Db.GetAsync(purchases, id, forUpdate: true))!;
		if (purchase["received_at"] is not null) { throw AppException.Transition("The purchase was already received."); }
		var now = await mutation.Db.NowAsync();
		var added = (double)purchase["quantity"]!;
		if (Tracked(product))
		{
			var items = mutation.Registry.App("trade_unique_item");
			added = await mutation.Db.ExecuteAsync($"UPDATE {items} SET {items["status"]} = 'buyed', {items["buying_date"]} = $2 WHERE {items["purchase"]} = $1 AND {items["status"]} = 'await stock'", id, now);
		}
		await mutation.Db.UpdateAsync(purchases, id, new Row { ["received_by"] = mutation.User.Uuid, ["received_at"] = now });
		await SetCurrentAsync(mutation, product, Current(product) + added);
		return Done(mutation, id);
	}

	// ---- sale / maintenance ----

	private static async Task<Outcome> UseAsync(Mutation mutation, JsonObject body, bool sale)
	{
		var product = await LockAsync(mutation, Input.Uuid(body, "stock_config"));
		var quantity = Quantity(body, Tracked(product));
		var given = Input.OptionalUuids(body, "items");
		var bringout = sale ? null : Input.OptionalUuid(body, "bringout_user");
		Guid[]? chosen = null;
		if (Tracked(product))
		{
			given ??= [];
			if (given.Distinct().Count() != given.Length) { throw AppException.Field("items", "An item is listed twice."); }
			if (given.Length > quantity) { throw AppException.Field("items", "More items are selected than the quantity."); }
			var items = await ItemsAsync(mutation, given);
			if (items.Count != given.Length || items.Any(i => !Equals(i["stock_config"], product["uuid"]) || !Usable.Contains((string)i["status"]!))) { throw AppException.Transition("A selected item is not a usable item of the product."); }
			chosen = [.. given, .. await FifoAsync(mutation, product, given, (int)quantity - given.Length)];
		}
		else if (given is not null) { throw AppException.Field("items", "The product is managed by quantity; items cannot be selected."); }
		else if (Current(product) < quantity) { throw Insufficient(); }
		var now = await mutation.Db.NowAsync();
		var log = new Row { ["product_id"] = product["product_id"], ["stock_config"] = product["uuid"], ["quantity"] = quantity, ["items"] = chosen, [sale ? "sold_by" : "used_by"] = mutation.User.Uuid, [sale ? "sold_at" : "used_at"] = now };
		if (!sale) { (log["bringout_user"], log["note"]) = (bringout, Input.OptionalText(body, "note")); }
		var uuid = await mutation.InsertAsync(sale ? "sales" : "maintenance", log);
		if (chosen is not null)
		{
			var change = sale ? new Row { ["status"] = "sold", ["sold_date"] = now, ["sales"] = uuid } : new Row { ["status"] = "used", ["used_date"] = now, ["maintenance"] = uuid };
			if (bringout is not null) { change["bringout_user"] = bringout; }
			await SetItemsAsync(mutation, chosen, change);
		}
		await SetCurrentAsync(mutation, product, Current(product) - quantity);
		return Done(mutation, uuid, 201, chosen);
	}

	// ---- reservation ----

	private static async Task<Outcome> ReserveAsync(Mutation mutation, JsonObject body, string from, string to)
	{
		var product = await LockAsync(mutation, Input.Uuid(body, "stock_config"));
		if (!Tracked(product)) { throw AppException.Field("stock_config", "The product is managed by quantity; items cannot be reserved."); }
		var given = Input.OptionalUuids(body, "items") ?? [];
		if (given.Length == 0) { throw AppException.Field("items", "At least one item is required."); }
		var items = await SelectionAsync(mutation, product, "items", given);
		if (items.Any(i => (string)i["status"]! != from)) { throw AppException.Transition($"Every item must be '{from}'."); }
		await SetItemsAsync(mutation, given, new Row { ["status"] = to });
		return Done(mutation, (Guid)product["uuid"]!, 200, given);
	}

	// ---- stocktaking ----

	private static async Task<Outcome> RequestAsync(Mutation mutation, Guid _, JsonObject body)
	{
		var product = await LockAsync(mutation, Input.Uuid(body, "stock_config"));
		var location = Input.OptionalText(body, "location");
		if (string.IsNullOrWhiteSpace(location)) { throw AppException.Field("location", "A value is required."); }
		var counted = Input.Number(body, "current");
		if (counted < 0) { throw AppException.Field("current", "Must be 0 or more."); }
		var (lost, waiting) = (Input.OptionalUuids(body, "requested_lost_items"), Input.OptionalUuids(body, "await_lost_items"));
		if (Tracked(product))
		{
			if (counted != Math.Floor(counted)) { throw AppException.Field("current", "Must be a whole number for an individually tracked product."); }
			var lostItems = await SelectionAsync(mutation, product, "requested_lost_items", lost ??= []);
			var waitingItems = await SelectionAsync(mutation, product, "await_lost_items", waiting ??= []);
			if (lost.Intersect(waiting).Any()) { throw AppException.Field("await_lost_items", "An item is in both lists."); }
			if (lostItems.Any(i => !Usable.Contains((string)i["status"]!))) { throw AppException.Transition("A requested lost item is not usable stock."); }
			if (waitingItems.Any(i => (string)i["status"]! != "await stock")) { throw AppException.Transition("An awaited lost item is not in 'await stock'."); }
			if (lost.Length > Math.Max(0, Current(product) - counted)) { throw AppException.Field("requested_lost_items", "More items are selected than the decrease."); }
		}
		else if (lost is not null || waiting is not null) { throw AppException.Field(lost is not null ? "requested_lost_items" : "await_lost_items", "The product is managed by quantity; items cannot be selected."); }
		var verifications = mutation.Registry.App("stocks_verification");
		if (await mutation.Db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {verifications} WHERE {verifications["target"]} = $1 AND {verifications["decision"]} = 'pending')", product["uuid"])) { throw AppException.Transition("The product already has a pending stocktaking."); }
		var uuid = await mutation.InsertAsync("stocks_verification", new Row
		{
			["target"] = product["uuid"], ["product_id"] = product["product_id"], ["location"] = location, ["current"] = counted, ["book_current"] = Current(product), ["requested_lost_items"] = lost, ["await_lost_items"] = waiting,
			["request_date"] = await mutation.Db.NowAsync(), ["request_user"] = mutation.User.Uuid, ["decision"] = "pending",
		});
		await Notifier.NotifyAsync(mutation, await Notifier.ActiveUsersAsync(mutation, managersOnly: true), "approval_request", "Stocktaking approval request",
			$"{product["product_id"]} ({location}): counted {Text(counted)}, book {Text(Current(product))}. Requested by {mutation.User.Name}.", (verifications.Table.Uuid, uuid));
		return Done(mutation, uuid, 201);
	}

	private static string Text(double value) => value.ToString(CultureInfo.InvariantCulture);

	private static async Task<Outcome> DecideAsync(Mutation mutation, Guid id, JsonObject body)
	{
		var decision = Input.Text(body, "decision");
		if (decision is not ("approve" or "reject")) { throw AppException.Field("decision", "Must be approve or reject."); }
		var verifications = mutation.Registry.App("stocks_verification");
		var found = await mutation.Db.GetAsync(verifications, id) ?? throw AppException.NotFound();
		var product = await LockAsync(mutation, (Guid)found["target"]!);
		var verification = (await mutation.Db.GetAsync(verifications, id, forUpdate: true))!;
		if ((string)verification["decision"]! != "pending") { throw AppException.Transition("The stocktaking was already decided."); }
		var now = await mutation.Db.NowAsync();
		var record = new Row { ["decision"] = decision, ["verdicter"] = mutation.User.Uuid, ["decided_at"] = now };
		if (decision == "approve")
		{
			var current = Current(product);
			if (current != (double)verification["book_current"]!) { throw new AppException(409, "stock_changed_since_request", "The stock changed since the request. Reject it and request a new stocktaking."); }
			var diff = (double)verification["current"]! - current;
			record["diff"] = diff;
			if (Tracked(product))
			{
				var (requested, waiting) = ((Guid[]?)verification["requested_lost_items"] ?? [], (Guid[]?)verification["await_lost_items"] ?? []);
				if (!await AllAsync(requested, Usable) || !await AllAsync(waiting, ["await stock"])) { throw AppException.Transition("The state of a selected item changed since the request."); }
				Guid[] lost = [.. requested, .. diff < 0 ? await FifoAsync(mutation, product, requested, (int)-diff - requested.Length) : [], .. waiting];
				await SetItemsAsync(mutation, lost, new Row { ["status"] = "lost", ["losted"] = now, ["verification"] = id });
				record["lost_items"] = lost;
				record["added_items"] = diff > 0 ? await IssueAsync(mutation, product, (int)diff, new Row { ["status"] = "buyed", ["buying_date"] = now, ["verification"] = id }) : Array.Empty<Guid>();
			}
			await SetCurrentAsync(mutation, product, current + diff);
		}
		await mutation.Db.UpdateAsync(verifications, id, record);
		await Notifier.NotifyAsync(mutation, [(Guid)verification["request_user"]!], "approval_result", decision == "approve" ? "Stocktaking approved" : "Stocktaking rejected",
			$"{verification["product_id"]} ({verification["location"]}): {decision} by {mutation.User.Name}.", (verifications.Table.Uuid, id));
		return Done(mutation, id);

		async Task<bool> AllAsync(Guid[] uuids, string[] states)
		{
			var items = await ItemsAsync(mutation, uuids);
			return items.Count == uuids.Length && items.All(i => states.Contains((string)i["status"]!));
		}
	}

	// ---- cleanup ----

	private async Task<Outcome> CleanupAsync(Mutation mutation)
	{
		var days = configuration.GetValue("Inventory:CleanupRetentionDays", 365);
		if (days < 1) { throw new InvalidOperationException("Inventory:CleanupRetentionDays must be 1 or more."); }
		var (db, products, items) = (mutation.Db, mutation.Registry.App("stock_config"), mutation.Registry.App("trade_unique_item"));
		var ended = $"CASE {items["status"]} WHEN 'sold' THEN {items["sold_date"]} WHEN 'used' THEN {items["used_date"]} WHEN 'lost' THEN {items["losted"]} END";
		var before = (await db.NowAsync()).AddDays(-days);
		// every individually tracked product is checked, so all of them are locked with the products of the target items
		var locked = await db.SelectAsync(products, $"WHERE {products["individual_tracking"]} OR uuid IN (SELECT {items["stock_config"]} FROM {items} WHERE {ended} < $1) ORDER BY uuid FOR UPDATE", before);
		var counts = (await db.RowsAsync($"SELECT {items["stock_config"]}, count(*) FROM {items} WHERE {items["status"]} = ANY($1) GROUP BY 1", [Usable])).ToDictionary(r => (Guid)r[0]!, r => (long)r[1]!);
		var broken = locked.Where(p => Tracked(p) && Current(p) != counts.GetValueOrDefault((Guid)p["uuid"]!)).ToList();
		if (broken.Count > 0)
		{
			throw new AppException(409, "integrity_check_failed", "The book stock differs from the items: " + string.Join(", ", broken.Select(p => $"{p["product_id"]} (current {Text(Current(p))}, items {counts.GetValueOrDefault((Guid)p["uuid"]!)})")) + ".");
		}
		var targets = await db.SelectAsync(items, $"WHERE {ended} < $1 ORDER BY uuid FOR UPDATE", before);
		var databank = new List<Guid>();
		var archived = 0;
		foreach (var group in targets.GroupBy(i => (Product: (Guid)i["stock_config"]!, Month: Month(i))).OrderBy(g => g.Key.Month).ThenBy(g => g.Key.Product))
		{
			var product = locked.First(p => (Guid)p["uuid"]! == group.Key.Product);
			var archive = (bool)product["audit_archive"]!;
			databank.Add(await mutation.InsertAsync("stock_databank", new Row
			{
				["product_id"] = product["product_id"], ["stock_config"] = product["uuid"], ["term_start"] = group.Key.Month, ["term_end"] = group.Key.Month.AddMonths(1).AddDays(-1),
				["sold_count"] = Count("sold"), ["used_count"] = Count("used"), ["lost_count"] = Count("lost"), ["archived_count"] = archive ? group.Count() : 0, ["removed_count"] = group.Count(),
				["book_current"] = Current(product), ["current_items"] = (int)counts.GetValueOrDefault(group.Key.Product),
			}));
			if (!archive) { continue; }
			foreach (var item in group)
			{
				var json = new JsonObject(items.Columns.Values.Select(c => KeyValuePair.Create(c.Name, JsonNode.Parse(Values.Typed(c, item[items.Columns.First(p => p.Value == c).Key])))));
				await mutation.InsertAsync("trade_unique_item_archive", new Row { ["item_uuid"] = item["uuid"], ["item"] = json.ToJsonString(), ["archived_at"] = await db.NowAsync() });
				archived++;
			}

			int Count(string status) => group.Count(i => (string)i["status"]! == status);
		}
		var removed = await db.ExecuteAsync($"DELETE FROM {items} WHERE uuid = ANY($1)", [targets.Select(t => (Guid)t["uuid"]!).ToArray()]);
		return new Outcome(200, new { databank, archived, removed }, null);

		static DateOnly Month(Row item)
		{
			var end = (DateTime)item[(string)item["status"]! switch { "sold" => "sold_date", "used" => "used_date", _ => "losted" }]!;
			return new DateOnly(end.Year, end.Month, 1);
		}
	}
}
