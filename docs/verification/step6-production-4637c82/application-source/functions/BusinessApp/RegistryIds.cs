namespace BusinessApp;

/// <summary>UUIDs of the Editor Registry entries the business functions refer to (tables and columns are identified by UUID, never by name).</summary>
public static class RegistryIds
{
	public static readonly IReadOnlyDictionary<string, (Guid Table, IReadOnlyDictionary<string, Guid> Columns)> Tables = new Dictionary<string, (Guid, IReadOnlyDictionary<string, Guid>)>
	{
		["users"] = (new("7a7f4b3c-4931-5a4f-bc08-405d5163ffab"), new Dictionary<string, Guid>
		{
			["name"] = new("a7c682fe-ba0d-52cc-95c9-9d4acd0f6824"),
			["auth_role"] = new("a7cb571f-7181-55c3-a6a9-4ccae0727c0e"),
			["business_role"] = new("0e379bc8-000c-5cd3-98b1-145b1a0ded9c"),
			["pass_hash"] = new("b2e0c8f5-cfe2-5f4b-b168-5bebba1c4b6b"),
			["current_status"] = new("82c6d107-c8e6-5e69-a026-78857598ec63"),
			["created_at"] = new("a58d7cf6-d433-55e5-9530-e8e6976813b1"),
		}),
		["employees"] = (new("93973718-5e42-5f43-a08a-ca7c63117830"), new Dictionary<string, Guid>
		{
			["user"] = new("0c19b405-0f34-59c2-acc3-7f0f28a8bb78"),
			["name"] = new("e46a487d-f075-5f25-af52-18da3e62e56d"),
			["kana"] = new("6084650c-b33b-5ec8-887c-f2a6275d8854"),
			["others"] = new("e7e5d206-ccc1-53b0-b6eb-059182584120"),
			["current_status"] = new("3d1f4074-f80d-5619-968a-e79db51ea65b"),
			["created_at"] = new("7b3f27aa-44f8-5eca-b3bd-475da8b6af3a"),
		}),
		["auth_sessions"] = (new("fb5b9bea-7673-5abf-b96d-d95659c89913"), new Dictionary<string, Guid>
		{
			["user"] = new("e4b256c3-d551-51a0-9d3a-0ec44b7971ed"),
			["family_id"] = new("6c10b48e-9fbf-5a0f-a388-d8537c9d01ed"),
			["token_hash"] = new("ba5bb370-c625-5bab-96d0-388d58c17372"),
			["expires_at"] = new("f846f45b-0763-5ef2-8792-2dc0c7861ba2"),
			["revoked_at"] = new("e4e5f95f-15b4-51a5-9475-ad90b3eda790"),
			["replaced_by"] = new("762e210c-ec3a-59fb-9703-8d55ef4bb544"),
			["created_at"] = new("1e66c647-8dc4-5a51-8fca-3316dbdc6f25"),
		}),
		["stock_config"] = (new("67f93c6a-7177-53c3-8ed1-18a39c149ba3"), new Dictionary<string, Guid>
		{
			["product_id"] = new("441dd67c-7bb4-512b-8ca2-d97d1ed92e67"),
			["name"] = new("6c9265c4-e961-537c-b334-8a5795809ec1"),
			["details"] = new("8dc50c20-9a66-5894-ab54-45834c8e674d"),
			["current"] = new("4610289a-bcc8-5bdd-b4d3-e65883d7c818"),
			["individual_tracking"] = new("36acfd1a-eb90-547f-911e-aceebc13c8fb"),
			["audit_archive"] = new("eac4d8c7-dfaf-5f24-bd12-c95ccccf92bd"),
			["current_status"] = new("5307b8aa-a01e-51d7-9df2-04ceeb03375e"),
			["created_at"] = new("874d05ae-933c-5e71-849f-d714727d1007"),
		}),
		["mutations"] = (new("bdbe3eb4-83fb-515d-94f2-29f60a97b485"), new Dictionary<string, Guid>
		{
			["idempotency_key"] = new("db0a356a-cb90-5386-93e3-4865a2c48260"),
			["request_hash"] = new("adddd75a-f76a-5a5d-9593-c530c1954a03"),
			["user"] = new("4a710aac-72f0-5231-aaa6-5cd398093de8"),
			["action"] = new("c618ef7e-6fcd-5f33-aa2c-43b014df056d"),
			["operation"] = new("b9625561-b2ad-5a17-8b04-ae68693bc4fd"),
			["target_table_id"] = new("70226b74-d07f-5788-8fcc-dec308be2b11"),
			["target_uuid"] = new("0e67f3ff-d84d-5e84-9d9a-5d4d9929623c"),
			["status"] = new("6502ba23-94b3-50f3-b8e8-a7188239d21b"),
			["response"] = new("4edd65ac-ca36-553e-ac35-f9b3c91b3e6c"),
			["error_code"] = new("e8c74471-3105-5da7-b658-83a2802971a9"),
			["created_at"] = new("6b072a2a-715d-57c9-91ee-f52ed0e05ba0"),
			["completed_at"] = new("3193d3a3-5dc5-56ce-9276-7f6c8c652a73"),
			["applied_order"] = new("15b4d949-2b64-51b4-9dab-0aeae3c1faaa"),
		}),
		["auth"] = (new("e779c387-4770-5535-a182-33c67fdaa5b2"), new Dictionary<string, Guid>
		{
			["user"] = new("d9ce804c-62d3-5086-8fea-2ef641cd80d2"),
			["name"] = new("b815aac1-1e02-5eea-b94c-7629c46224ed"),
			["action"] = new("33e4f5ec-fe29-5fe1-9269-63289fd90457"),
			["status"] = new("0bb2180d-d5a3-55b6-bc14-ac4db4646fc9"),
			["reason"] = new("719e4807-b5b2-5904-8970-ecc769a72ef0"),
			["created_at"] = new("39e0b1e9-1c81-5c97-9400-2f84146eaa3b"),
		}),
		["items_status"] = (new("736428a2-8351-5f17-8f1b-6f6c13e68649"), new Dictionary<string, Guid>
		{
			["mutation_uuid"] = new("31fdf4d7-312c-5b69-8b15-47da65c4adde"),
			["table_id"] = new("3fa6e75c-5800-53c4-961a-de8785ab8816"),
			["row_uuid"] = new("8327a801-25e2-5478-9baa-58e48246ba57"),
			["action"] = new("58b83bfc-0108-5604-831f-883197697ff6"),
			["status"] = new("3fe800c6-5d88-56c0-b796-172a31c33257"),
			["created_at"] = new("db5a561f-6c71-5c53-b3eb-a77c10940de3"),
		}),
		["items_data"] = (new("f84c8f6c-fe74-5dfc-b9d4-babb68c5145b"), new Dictionary<string, Guid>
		{
			["mutation_uuid"] = new("0d01eba5-335d-5158-bbee-10c99b8756d5"),
			["table_id"] = new("dba098fc-e13c-531b-b89a-b5747d0ddce1"),
			["row_uuid"] = new("8e1700b5-0d7f-5a82-b376-9e815e302df3"),
			["column_uuid"] = new("8849153c-47b8-5b64-b22f-295cc97cff50"),
			["column_name"] = new("3aa0baf7-6f48-5a30-aaca-171587c9caad"),
			["column_kind"] = new("dda95d09-0359-54ac-b2fb-1c402a943621"),
			["value"] = new("683d4be7-ce68-546a-abcf-354348552e83"),
			["created_at"] = new("b3e23bff-0e78-5626-a375-d054a91173c4"),
		}),
		["dashboard"] = (new("71c73288-60cd-5a11-abdf-3db12523749f"), new Dictionary<string, Guid>
		{
			["body_markdown"] = new("bc453e0d-8465-551d-b40d-1224ee4e3867"),
			["author"] = new("477c3eff-898c-573f-b472-9361700ea63e"),
			["created_at"] = new("fa43b0bd-f430-55e6-9921-ed6340fa1ac4"),
		}),
		["notifications"] = (new("d32e919f-9afe-570e-a590-b378e24bbf85"), new Dictionary<string, Guid>
		{
			["recipient"] = new("5fe1a81e-edb6-55aa-8188-f32795e5dfe7"),
			["kind"] = new("c3293882-928b-55b7-bad9-5df5be688466"),
			["title"] = new("124983f3-50bb-561c-9aad-d48ef8301428"),
			["body"] = new("d61dd285-59c4-5de4-8911-bf6daa8b4991"),
			["source_table_id"] = new("ef8afb3a-95a8-5e2e-8c06-0f67415f26a9"),
			["source_uuid"] = new("a17e17db-047b-52d1-aae7-b60b0c5cb935"),
			["read_at"] = new("4c183293-ba65-5d7d-90f3-dba822e706d2"),
			["created_at"] = new("397c48f5-282c-55e6-8c57-99d6c13cdbe2"),
		}),
		["aggregated"] = (new("13a5b045-02c8-5b54-950e-9d9ab93d2327"), new Dictionary<string, Guid>
		{
			["aggregate_id"] = new("5d8f4d56-25b4-5dee-91cf-4c58afc2837e"),
			["spec"] = new("3cda4124-be97-5a58-9c6c-1d1669e3e1b7"),
			["period_kind"] = new("17f62d36-6f69-55c8-aa91-92c88b28b53a"),
			["start_date"] = new("df7a2b62-5bf6-5631-8ff8-994bd03dbbb3"),
			["end_date"] = new("c5de6cce-0ce5-5ac9-8226-1316931509f5"),
			["values"] = new("86545ca9-96e5-5e72-b6fc-3411b01d16bf"),
			["status"] = new("f5e192b0-2683-5fe1-ac79-47a547fdc24c"),
			["operator"] = new("fbb1c17e-f6fc-5f60-b3f5-cba81d52fc09"),
			["recomputed_from"] = new("bee88921-b1ce-572d-bd52-9db8288700d3"),
			["created_at"] = new("7a0ec5c9-dffe-54ef-9207-273cf93f6d36"),
		}),
		["purchase"] = (new("f498daf4-1fd1-537d-9c38-26d73b60c2cc"), new Dictionary<string, Guid>
		{
			["product_id"] = new("5d452158-c85b-5489-a583-950a7137c45f"),
			["stock_config"] = new("e71e9ff2-7615-5668-82b8-f45bd229780c"),
			["quantity"] = new("d80959d8-ecbb-5721-ab97-e45df6f05785"),
			["ordered_by"] = new("26a0bef9-7ef8-5fc3-baa7-f32c47988d0d"),
			["ordered_at"] = new("dce42160-f18a-5c6e-9bab-dd6aeae52a32"),
			["received_by"] = new("a024daf4-5566-5b2f-93d3-e2ef9acadff4"),
			["received_at"] = new("51b2d0d4-67bc-5493-b35c-bbce4cd5b7c0"),
			["items"] = new("73cd1d88-2aba-566c-91ed-a31b45a59a56"),
			["created_at"] = new("5c543375-a83e-5268-a9be-bd789420a492"),
		}),
		["sales"] = (new("75095bf0-c128-5240-bc94-4bd22697cf9d"), new Dictionary<string, Guid>
		{
			["product_id"] = new("e852ebd0-b86b-5033-88be-2fb70a5f69ff"),
			["stock_config"] = new("fa9a0499-f4d6-5dc5-af0c-4879ee69d4ce"),
			["quantity"] = new("b49d98a7-709a-5771-accf-5a1a236ca540"),
			["sold_by"] = new("3e2d59ab-1f90-54e4-b87d-52b6e43a51fb"),
			["sold_at"] = new("67ce426f-26b7-5e64-9ace-291f423ba7bb"),
			["items"] = new("7d231272-7434-5127-996d-bdb1b5780798"),
			["created_at"] = new("5c59f240-8cfe-5693-b4e7-0edf9e8afb00"),
		}),
		["maintenance"] = (new("bbf3fe09-0548-5ff2-8cc9-2f872743fb2a"), new Dictionary<string, Guid>
		{
			["product_id"] = new("6997e07f-cdc0-54eb-bc08-bd80f10dbacc"),
			["stock_config"] = new("0585f1d1-2f8b-5bac-8c57-c56da3713b1c"),
			["quantity"] = new("ae258a86-10cd-59c3-a642-1b0f60206206"),
			["used_by"] = new("032d50e1-2399-53e8-a3b8-e5c1daedf6e0"),
			["used_at"] = new("2f4dc3a6-cc7c-59a1-8ec8-239dbf102216"),
			["bringout_user"] = new("7c5448e7-6522-55ed-9ad8-00db8de78f33"),
			["items"] = new("1fca3131-84e1-5acf-be31-65209e51c8bc"),
			["note"] = new("9634a20f-e1e5-578c-9d25-ff31eb34f6b2"),
			["created_at"] = new("6b745da6-05d9-5092-a1b7-0bdbfc36694f"),
		}),
		["stocks_verification"] = (new("54945c2c-e69f-5c6e-bec6-ae83c907bb45"), new Dictionary<string, Guid>
		{
			["target"] = new("0a474249-b6b8-50b5-ada2-ea4fd2f22b7e"),
			["product_id"] = new("607b83eb-3253-5605-a26a-0358eecf4aff"),
			["location"] = new("500b670d-c9ab-5c29-ad8c-955dfe9b4b49"),
			["current"] = new("30fcefbd-a666-5cfa-bfff-c98ee6b55d2a"),
			["book_current"] = new("7152d974-f62e-5486-87a5-711145264009"),
			["diff"] = new("1bd72520-3711-59b4-bb3a-4c722dc4cabb"),
			["requested_lost_items"] = new("127e6e62-645b-52d9-aef2-dc8520dca9a8"),
			["await_lost_items"] = new("9eb39ed8-1042-5002-997d-fe6cd77eb95b"),
			["lost_items"] = new("6b9a4191-09cb-5001-903b-b5922eca3fb6"),
			["added_items"] = new("5dbe1a4c-28c9-5a00-be43-174148af8861"),
			["request_date"] = new("c9650639-3303-5534-bd22-5b3e8112ed5c"),
			["request_user"] = new("5f6c018f-6d18-56ac-b933-9a7ba6cb5766"),
			["decision"] = new("c09ec5e1-cbbd-5f5e-a4e9-20dd2ebeaa05"),
			["verdicter"] = new("34b0b320-79f6-5e20-8141-dd0bed16c46a"),
			["decided_at"] = new("7276b126-628a-5612-8257-4d3da8df87ac"),
			["created_at"] = new("fc99ff3e-ded5-52fc-9589-ce4c2262f8e4"),
		}),
		["trade_unique_item"] = (new("96203aff-191a-5a4b-9179-076931e0ea2a"), new Dictionary<string, Guid>
		{
			["product_id"] = new("bea4aca3-89ac-5cf3-bbea-0e973c75b9b0"),
			["stock_config"] = new("19b31191-1ab9-52f7-8a56-cf135c441080"),
			["purchase"] = new("7bd950e5-7b4b-5de8-8115-9c1f6dbb3ed9"),
			["sales"] = new("0123ab98-15ad-5e7d-b263-116490d626f9"),
			["maintenance"] = new("7e0991aa-f8be-5b22-bea6-2bdaf3648872"),
			["verification"] = new("51ffca90-dfd1-5e69-b522-a314e71a73b9"),
			["buying_date"] = new("019d9193-ed25-5ddd-89d6-05e634e177ad"),
			["sold_date"] = new("0c713434-b923-5565-9bd5-011408b79cb1"),
			["used_date"] = new("97830968-c4ac-59c6-ad16-6c0fb13eabc0"),
			["losted"] = new("ec01e314-f717-54b6-9214-00215eefc330"),
			["status"] = new("01abe9e7-bef0-5d25-85da-2362ab8307fa"),
			["bringout_user"] = new("b6a03369-3f12-5efc-84ac-0fa8eea0a1e9"),
			["created_at"] = new("100b9b5b-386b-5358-b3d5-91dacec8771a"),
		}),
		["stock_databank"] = (new("47deab6a-f435-5da1-8a73-34eba07f6aa2"), new Dictionary<string, Guid>
		{
			["product_id"] = new("86139917-2754-59f2-b389-d9cbfda1b1f5"),
			["stock_config"] = new("943c06ce-da83-5718-a7f3-a867f4ad2bb0"),
			["term_start"] = new("753b36d4-f3b8-59f6-b5f0-12557fda8924"),
			["term_end"] = new("9c90af0d-458d-5cae-8a20-18a49a98e474"),
			["sold_count"] = new("616837e7-06ae-55d5-9229-b2565ab42496"),
			["used_count"] = new("2bece3c7-e8fb-505f-b5b8-c612a28ce7cb"),
			["lost_count"] = new("910c1519-033d-51f7-9ede-d503561963db"),
			["archived_count"] = new("e95c68ba-6c58-5c74-a76d-b05320f70599"),
			["removed_count"] = new("9f64ab96-b5be-545b-840a-16842086d1fa"),
			["book_current"] = new("cc0e320b-7f39-5707-a695-d4a9020b40db"),
			["current_items"] = new("e5bb903a-1ab3-5af5-a27b-5a90f17cd99c"),
			["created_at"] = new("dc3bc989-cf51-51d0-af89-1a29dd68ed06"),
		}),
		["trade_unique_item_archive"] = (new("bf8b950a-73fc-59f3-8838-d44a0ecf72e5"), new Dictionary<string, Guid>
		{
			["item_uuid"] = new("e1bd1730-afc9-58a8-8a2d-7a3181a22ef2"),
			["item"] = new("0a8ab944-bc10-5684-97f1-9e41e2d4c2cd"),
			["archived_at"] = new("7b14f5e2-a6d1-5c08-a34c-046e0f37523e"),
			["created_at"] = new("0d611760-2f0a-50c5-88bf-e81430408d7c"),
		}),
	};
}
