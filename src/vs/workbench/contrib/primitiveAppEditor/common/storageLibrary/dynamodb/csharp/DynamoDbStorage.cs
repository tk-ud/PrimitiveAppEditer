/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - DynamoDB Storage Library, C# (library.storage-dynamodb-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5. DynamoDB Storage)
 *  Boundary: Host Storage Library.md (5. Storage Contract), App Editer.md (32. Runtime Save Data)
 *  Depends on the Storage Port and AWSSDK.DynamoDBv2 only: no Runtime Library, Function Library, Host or Lambda type.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Amazon.DynamoDBv2;
using Amazon.DynamoDBv2.Model;
using Amazon.Runtime;

namespace PrimitiveAppEditor.Storage.DynamoDb
{
	/// <summary>The names of the three tables. Their key schema is <c>tables.json</c>; the Application creates them.</summary>
	public sealed record DynamoDbTables(string Current, string Log, string Rows);

	/// <summary>
	/// The Storage Port on DynamoDB: Save Data in the current and log tables, and point reads of the rows table. A save is one
	/// TransactWriteItems whose token is its Save Event, so the retries inside the SDK keep at most one Save Event; this Library itself
	/// repeats no save. It never scans, queries or creates a table.
	/// </summary>
	public sealed class DynamoDbStorage : ISaveDataStorage, IStateReader, IDisposable
	{
		/// <summary>The size limit of a DynamoDB item (attribute names and values).</summary>
		private const int MaxItemBytes = 400 * 1024;

		/// <summary>
		/// The UTF-8 bytes of canonical JSON text every save can store: the item limit without the longest stored key (512 code points of
		/// 4 bytes), the two UUIDs and the attribute names. The Storage Library Registry declares it as <c>max_data_bytes</c>.
		/// </summary>
		public const int MaxDataBytes = MaxItemBytes - StoredKey.MaxCodePoints * 4 - 2 * 36 - (3 + 4 + 6 + 4);

		/// <summary>The keys DynamoDB accepts in one BatchGetItem.</summary>
		private const int MaxBatchKeys = 100;

		/// <summary>The consecutive BatchGetItem responses without any row after which a read is failed.</summary>
		private const int MaxEmptyReads = 8;

		private const string InvalidKey = "the stored key is not text of 1 to 512 code points";

		private readonly IAmazonDynamoDB _client;
		private readonly DynamoDbTables _tables;
		private readonly Func<Guid> _generateUuid;

		/// <param name="client">The DynamoDB client. This Storage disposes it.</param>
		/// <param name="generateUuid">Generator of Save Event and current identities (default: <see cref="Guid.NewGuid"/>).</param>
		public DynamoDbStorage(IAmazonDynamoDB client, DynamoDbTables tables, Func<Guid>? generateUuid = null)
		{
			_client = client ?? throw new ArgumentNullException(nameof(client));
			_tables = tables ?? throw new ArgumentNullException(nameof(tables));
			_generateUuid = generateUuid ?? Guid.NewGuid;
		}

		public static StorageDescriptor Descriptor { get; } =
			new StorageDescriptor("dynamodb", Array.AsReadOnly(new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead }));

		/// <summary>
		/// Throws when a configured table cannot be described, does not exist, or has another key schema than <c>tables.json</c>. The
		/// message names the environment variable, not its value.
		/// </summary>
		public async Task VerifyTablesAsync(CancellationToken cancellationToken)
		{
			foreach (var (variable, table, schema) in new[]
			{
				("CurrentTable", _tables.Current, "key HASH S"),
				("LogTable", _tables.Log, "uuid HASH S"),
				("RowsTable", _tables.Rows, "t HASH S, r RANGE S"),
			})
			{
				string found;
				try
				{
					var description = (await _client.DescribeTableAsync(new DescribeTableRequest { TableName = table }, cancellationToken).ConfigureAwait(false)).Table;
					found = string.Join(", ", description.KeySchema.OrderBy(key => key.KeyType == KeyType.HASH ? 0 : 1).Select(key =>
						$"{key.AttributeName} {key.KeyType} {description.AttributeDefinitions.First(attribute => attribute.AttributeName == key.AttributeName).AttributeType}"));
				}
				catch (Exception error)
				{
					throw new InvalidOperationException($"{DynamoDbDiagnostics.Of("describe", error)}: PrimitiveStorage__DynamoDb__{variable}");
				}
				if (found != schema)
				{
					throw new InvalidOperationException($"dynamodb: the key schema of PrimitiveStorage__DynamoDb__{variable} is '{found}', not '{schema}'");
				}
			}
		}

		public async Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
		{
			if (!StoredKey.IsValid(storedKey))
			{
				return SaveDataResult.Failed(DynamoDbDiagnostics.Text("save", InvalidKey));
			}
			try
			{
				var json = DynamoDbJson.Write(data);
				var bytes = Encoding.UTF8.GetByteCount(json);
				if (bytes > MaxDataBytes)
				{
					return SaveDataResult.Failed(DynamoDbDiagnostics.Text("save", $"the data has {bytes} bytes, more than max_data_bytes {MaxDataBytes}"));
				}
				var saveId = Text(_generateUuid());
				var request = new TransactWriteItemsRequest
				{
					ClientRequestToken = saveId,
					TransactItems = new List<TransactWriteItem>
					{
						new TransactWriteItem
						{
							Put = new Put
							{
								TableName = _tables.Log,
								Item = new Dictionary<string, AttributeValue>
								{
									["uuid"] = new AttributeValue(saveId),
									["timestamptz"] = new AttributeValue(DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'", CultureInfo.InvariantCulture)),
								},
								ConditionExpression = "attribute_not_exists(#uuid)",
								ExpressionAttributeNames = new Dictionary<string, string> { ["#uuid"] = "uuid" },
							},
						},
						new TransactWriteItem
						{
							Update = new Update
							{
								TableName = _tables.Current,
								Key = CurrentKey(storedKey),
								UpdateExpression = "SET #saveId = :saveId, #data = :data, #uuid = if_not_exists(#uuid, :newUuid)",
								ExpressionAttributeNames = new Dictionary<string, string> { ["#saveId"] = "saveId", ["#data"] = "data", ["#uuid"] = "uuid" },
								ExpressionAttributeValues = new Dictionary<string, AttributeValue>
								{
									[":saveId"] = new AttributeValue(saveId),
									[":data"] = new AttributeValue(json),
									[":newUuid"] = new AttributeValue(Text(_generateUuid())),
								},
							},
						},
					},
				};
				cancellationToken.ThrowIfCancellationRequested();
				// A save that has been sent is not cancelled: its outcome would be unknown.
				await _client.TransactWriteItemsAsync(request, CancellationToken.None).ConfigureAwait(false);
				return SaveDataResult.Saved();
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return SaveDataResult.Failed(DynamoDbDiagnostics.Of("save", error));
			}
		}

		public async Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken)
		{
			if (!StoredKey.IsValid(storedKey))
			{
				return SaveDataResult.Failed(DynamoDbDiagnostics.Text("load", InvalidKey));
			}
			try
			{
				var response = await _client.GetItemAsync(new GetItemRequest { TableName = _tables.Current, Key = CurrentKey(storedKey), ConsistentRead = true }, cancellationToken).ConfigureAwait(false);
				return response.Item is { Count: > 0 } item ? SaveDataResult.Loaded(ReadAttribute(item, "data")) : SaveDataResult.NotFound();
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return SaveDataResult.Failed(DynamoDbDiagnostics.Of("load", error));
			}
		}

		public async Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
		{
			if (addresses is null)
			{
				throw new ArgumentNullException(nameof(addresses));
			}
			try
			{
				var requested = addresses.Distinct().ToArray();
				// Only UUIDs are identities: no row exists under another text, and DynamoDB refuses some of them as a key.
				var rows = requested.Where(address => Guid.TryParse(address.Table, out _) && Guid.TryParse(address.Row, out _)).ToLookup(address => (address.Table, address.Row));
				var values = new Dictionary<StateAddress, JsonNode?>();
				foreach (var batch in rows.Select(row => row.Key).Chunk(MaxBatchKeys))
				{
					await ReadBatchAsync(batch, item =>
					{
						foreach (var address in rows[(item["t"].S, item["r"].S)].Where(address => item.ContainsKey(address.Column)))
						{
							values[address] = ReadAttribute(item, address.Column);
						}
					}, cancellationToken).ConfigureAwait(false);
				}
				var missing = requested.Where(address => !values.ContainsKey(address)).ToArray();
				return missing.Length > 0 ? StateReadResult.NotFound(missing) : StateReadResult.Read(values);
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return StateReadResult.Failed(DynamoDbDiagnostics.Of("initial_read", error));
			}
		}

		/// <summary>Reads the rows, asking again for the keys DynamoDB leaves unprocessed. A row that does not exist is not received.</summary>
		private async Task ReadBatchAsync(IReadOnlyCollection<(string Table, string Row)> rows, Action<Dictionary<string, AttributeValue>> receive, CancellationToken cancellationToken)
		{
			var pending = rows.Select(row => new Dictionary<string, AttributeValue> { ["t"] = new AttributeValue(row.Table), ["r"] = new AttributeValue(row.Row) }).ToList();
			for (var emptyReads = 0; pending.Count > 0;)
			{
				var response = await _client.BatchGetItemAsync(new BatchGetItemRequest
				{
					RequestItems = new Dictionary<string, KeysAndAttributes> { [_tables.Rows] = new KeysAndAttributes { Keys = pending, ConsistentRead = true } },
				}, cancellationToken).ConfigureAwait(false);
				// One table is read, so the entries need no lookup by name (a table given as an ARN is answered under its name).
				foreach (var item in response.Responses?.Values.SelectMany(items => items) ?? Enumerable.Empty<Dictionary<string, AttributeValue>>())
				{
					receive(item);
				}
				var unprocessed = response.UnprocessedKeys?.Values.SelectMany(keys => keys.Keys).ToList() ?? new List<Dictionary<string, AttributeValue>>();
				if (unprocessed.Count > 0)
				{
					emptyReads = unprocessed.Count < pending.Count ? 0 : emptyReads + 1;
					if (emptyReads == MaxEmptyReads)
					{
						throw new DynamoDbStorageException("DynamoDB left rows unprocessed");
					}
					if (emptyReads > 0)
					{
						await Task.Delay(TimeSpan.FromMilliseconds(25 << emptyReads), cancellationToken).ConfigureAwait(false);
					}
				}
				pending = unprocessed;
			}
		}

		private static Dictionary<string, AttributeValue> CurrentKey(string storedKey) => new Dictionary<string, AttributeValue> { ["key"] = new AttributeValue(storedKey) };

		private static JsonNode? ReadAttribute(Dictionary<string, AttributeValue> item, string name)
			=> DynamoDbJson.Read((item.TryGetValue(name, out var value) ? value.S : null) ?? throw new DynamoDbStorageException("a stored value is not JSON text"));

		private static string Text(Guid uuid) => uuid.ToString("D", CultureInfo.InvariantCulture);

		private static bool IsCancellation(Exception error, CancellationToken cancellationToken) => error is OperationCanceledException && cancellationToken.IsCancellationRequested;

		public void Dispose() => _client.Dispose();
	}

	/// <summary>
	/// Diagnostics name the Storage, the operation and the reason. Exception messages are left out: they can carry the account, role,
	/// table or endpoint.
	/// </summary>
	internal static class DynamoDbDiagnostics
	{
		public static string Text(string operation, string reason) => $"dynamodb: {operation} failed: {reason}";

		public static string Of(string operation, Exception error) => Text(operation, error switch
		{
			TransactionCanceledException cancelled => $"transaction cancelled ({string.Join(", ", (cancelled.CancellationReasons ?? new List<CancellationReason>()).Select(reason => Code(reason.Code)))})",
			AmazonServiceException { ErrorCode: { Length: > 0 } code } => $"{Condition(code)} ({Code(code)})",
			DynamoDbStorageException storage => storage.Message,
			_ when Causes(error).Any(cause => cause is TimeoutException or OperationCanceledException) => "timeout",
			_ when Causes(error).Any(cause => cause is HttpRequestException) => "the connection to DynamoDB failed",
			AmazonClientException => "the AWS client could not send the request (credentials or configuration)",
			_ => $"unexpected {error.GetType().Name}",
		});

		private static IEnumerable<Exception> Causes(Exception error)
		{
			for (var cause = error; cause is not null; cause = cause.InnerException)
			{
				yield return cause;
			}
		}

		/// <summary>An error code is a word; anything else is not repeated.</summary>
		private static string Code(string? code) => code is { Length: > 0 and <= 64 } && code.All(char.IsAsciiLetterOrDigit) ? code : "unknown";

		private static string Condition(string code) => code switch
		{
			"ResourceNotFoundException" => "a configured table does not exist",
			"ValidationException" => "the request does not match the table or a DynamoDB limit",
			"AccessDeniedException" or "UnrecognizedClientException" or "InvalidSignatureException" or "ExpiredTokenException" or "MissingAuthenticationTokenException" or "IncompleteSignatureException" => "authorization refused",
			"ProvisionedThroughputExceededException" or "RequestLimitExceeded" or "ThrottlingException" => "throttled",
			_ => "DynamoDB error",
		};
	}

	/// <summary>A failure found by this Library; its message goes into the diagnostics, so it holds no connection information.</summary>
	internal sealed class DynamoDbStorageException : Exception
	{
		public DynamoDbStorageException(string message) : base(message)
		{
		}
	}
}
