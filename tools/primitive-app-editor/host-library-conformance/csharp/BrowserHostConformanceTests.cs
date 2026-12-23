/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the Frontend path: host-browser-typescript against a running Host (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Conformance Vectors, 11. Verification)
 *  Boundary: App Editer.md (31. Frontend Persistence Host, 31. Persistence Host Conformance Vectors)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using PrimitiveApplication.Api;
using PrimitiveAppEditor.StorageConformance;
using Xunit;
using static PrimitiveAppEditor.HostConformance.HostVectors;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>The browser Host compiled for node (../browser/runner.ts). Without node or the npm dependencies of the repository the tests fail.</summary>
	public sealed class BrowserHost : IDisposable
	{
		private static readonly string Repository = Path.GetFullPath(Path.Combine(HostUnderTest.ContribDirectory, "../../../../../.."));

		private readonly string _directory = Path.Combine(Path.GetTempPath(), $"pae-browser-host-{Guid.NewGuid():N}");

		public BrowserHost()
		{
			Directory.CreateDirectory(_directory);
			var compiled = RunAsync(null, Path.Combine(Repository, "node_modules/.bin/tsc"), "--outDir", _directory, "--rootDir", Repository, "--strict",
				"--module", "esnext", "--moduleResolution", "bundler", "--target", "es2022", "--lib", "es2024,dom,dom.iterable", "--types", "node", "--typeRoots", Path.Combine(Repository, "node_modules/@types"),
				"--skipLibCheck", Path.Combine(Repository, "tools/primitive-app-editor/host-library-conformance/browser/runner.ts")).GetAwaiter().GetResult();
			Assert.True(compiled.ExitCode == 0, compiled.Output);
			File.WriteAllText(Path.Combine(_directory, "package.json"), "{\"type\":\"module\"}");
		}

		public async Task<JsonObject> RunAsync(JsonObject command)
		{
			var (exitCode, output) = await RunAsync(command.ToJsonString(), Path.Combine(_directory, "tools/primitive-app-editor/host-library-conformance/browser/runner.js"));
			Assert.True(exitCode == 0, output);
			return JsonNode.Parse(output)!.AsObject();
		}

		private static async Task<(int ExitCode, string Output)> RunAsync(string? input, params string[] arguments)
		{
			using var process = Process.Start(new ProcessStartInfo("node", arguments) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true })!;
			var output = process.StandardOutput.ReadToEndAsync();
			var error = process.StandardError.ReadToEndAsync();
			await process.StandardInput.WriteAsync(input);
			process.StandardInput.Close();
			await process.WaitForExitAsync();
			return (process.ExitCode, process.ExitCode == 0 ? await output : $"node exited with {process.ExitCode}\n{await output}{await error}");
		}

		public void Dispose() => Directory.Delete(_directory, true);
	}

	/// <summary>The Application's decision in the tests: the scope is a header the Application sends with its requests.</summary>
	public sealed class HeaderScope : IPersistenceScopeProvider
	{
		public string? GetScope(HttpContext context) => context.Request.Headers["x-user"].FirstOrDefault();
	}

	public sealed partial class HostConformanceTests : IClassFixture<BrowserHost>
	{
		private static JsonObject Command(HostUnderTest host, string? user) => new JsonObject
		{
			["base"] = host.Address,
			["headers"] = user is null ? new JsonObject() : new JsonObject { ["x-user"] = user },
		};

		/// <summary>Every batch sent by the browser Host gives the expected Results, and both adapters end in the same Storage state.</summary>
		[Theory]
		[MemberData(nameof(PersistenceCases))]
		public async Task PersistenceVectorFromTheBrowserHost(string file, string name)
		{
			var entry = Case(file, name);
			var scope = entry["scope"]!["scope"]?.GetValue<string>();
			var states = new List<string>();
			foreach (var adapter in Adapters)
			{
				var initial = entry["initial"]!.DeepClone().AsObject();
				initial["tables"] = new JsonArray();
				await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
				foreach (var batch in entry["batches"]!.AsArray())
				{
					var requests = batch!["requests"]!.AsArray();
					await using var host = await HostUnderTest.StartAsync(FrontendDefinition(requests), services =>
					{
						storage.Register(services);
						if (Text(entry["scope"]!, "mode") == "named")
						{
							services.AddSingleton<IPersistenceScopeProvider, HeaderScope>();
						}
					});
					var command = Command(host, scope);
					command["requests"] = requests.DeepClone();
					var outcome = await _browser.RunAsync(command);
					AssertJson(batch["results"], outcome["results"], $"{adapter} {outcome["diagnostic"]}");
				}
				var state = await storage.ReadAsync();
				var errors = new List<string>();
				StorageVectors.CompareState(state, StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }), entry["expect"]!.AsObject(), errors);
				Assert.True(errors.Count == 0, $"{adapter}\n  " + string.Join("\n  ", errors));
				states.Add(Normalize(state, initial));
			}
			Assert.Equal(states[0], states[1]);
		}

		/// <summary>Load -> frames -> endpoint -> Storage -> the target of the next frame.</summary>
		[Fact]
		public async Task FramesOfTheBrowserHostSaveAndLoadThroughTheEndpoint()
		{
			foreach (var adapter in Adapters)
			{
				var (definition, initial) = RuntimeApplication("frontend");
				await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
				await using var host = await HostUnderTest.StartAsync(definition, storage.Register);
				var table = definition["tables"]![0]!;
				var row = initial["tables"]![0]!["rows"]![0]!;
				var command = Command(host, null);
				command["definition"] = definition.DeepClone();
				command["rows"] = new JsonObject
				{
					[Text(row, "uuid")] = new JsonObject(table["columns"]!.AsArray().Where(column => column!["uuid"] is not null)
						.Select(column => KeyValuePair.Create(Text(column!, "name"), row["values"]![Text(column!, "uuid")]?.DeepClone()))),
				};
				command["frames"] = JsonNode.Parse("[{\"time\":1,\"progress\":0,\"input\":{\"save\":true}},{\"time\":2,\"progress\":0,\"input\":{\"amount\":1},\"events\":[{\"key\":\"load\"}]},{\"time\":3,\"progress\":0}]");
				var outcome = await _browser.RunAsync(command);

				AssertJson("[]", outcome["diagnostics"]);
				AssertJson($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":{{\"hp\":80}}}}]", outcome["frames"]![0]!["persistence"]);
				AssertJson($"[{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\",\"status\":\"not_found\"}}]", outcome["frames"]![2]!["diagnostics"]);
				AssertJson($"{{\"{Saved}\":true,\"{Loaded}\":{{\"hp\":80}},\"{Missing}\":{{\"v\":0}},\"{Amount}\":1}}", outcome["state"]!["entities"]![0]!["properties"]);
				// The frames with an input are the first two; each saved once.
				Assert.Equal(2, (await storage.ReadAsync()).SaveEvents.Count);
			}
		}
	}
}
