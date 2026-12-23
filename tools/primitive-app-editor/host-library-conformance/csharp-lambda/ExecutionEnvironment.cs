/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, one Lambda execution environment (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host, 11. Verification)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading.Tasks;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>
	/// The function under one Lambda Runtime Interface Emulator. The first invocation runs the INIT phase. PAE_LAMBDA_RIE is the path of
	/// the emulator; without it every test fails: a missing emulator is not a success.
	/// </summary>
	public sealed class ExecutionEnvironment : IAsyncDisposable
	{
		/// <summary>PAE_LAMBDA_FUNCTION names a published function to test instead of the one built with the tests.</summary>
		public static readonly string Function = Environment.GetEnvironmentVariable("PAE_LAMBDA_FUNCTION") is { Length: > 0 } published
			? published
			: Path.Combine(AppContext.BaseDirectory, "PrimitiveAppEditor.LambdaFunction");

		private readonly Process _process;
		private readonly HttpClient _client;
		private readonly StringBuilder _log = new StringBuilder();

		private ExecutionEnvironment(Process process, int port)
		{
			_process = process;
			_client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri($"http://127.0.0.1:{port}"), Timeout = TimeSpan.FromMinutes(1) };
			DataReceivedEventHandler receive = (_, line) =>
			{
				lock (_log)
				{
					_log.AppendLine(line.Data);
				}
			};
			process.OutputDataReceived += receive;
			process.ErrorDataReceived += receive;
			process.BeginOutputReadLine();
			process.BeginErrorReadLine();
		}

		private static string Emulator => Environment.GetEnvironmentVariable("PAE_LAMBDA_RIE") is { Length: > 0 } path
			? path
			: throw new InvalidOperationException("The Lambda Runtime Interface Emulator is not available: set PAE_LAMBDA_RIE (README.md)");

		/// <summary>What the function and the emulator wrote, which AWS Lambda sends to CloudWatch Logs.</summary>
		public string Log
		{
			get
			{
				lock (_log)
				{
					return _log.ToString();
				}
			}
		}

		public static ProcessStartInfo StartInfo(string file, IReadOnlyDictionary<string, string> variables)
		{
			var start = new ProcessStartInfo(file) { RedirectStandardOutput = true, RedirectStandardError = true };
			foreach (var name in new[] { "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy" })
			{
				start.Environment.Remove(name);
			}
			// The function runs on the .NET of the tests.
			start.Environment["DOTNET_ROOT"] = Path.GetFullPath(Path.Combine(RuntimeEnvironment.GetRuntimeDirectory(), "../../.."));
			foreach (var (name, value) in variables)
			{
				start.Environment[name] = value;
			}
			return start;
		}

		public static async Task<ExecutionEnvironment> StartAsync(IReadOnlyDictionary<string, string> variables)
		{
			var emulator = Emulator;
			var (port, runtimePort) = FreePorts();
			var start = StartInfo(emulator, variables);
			foreach (var argument in new[] { "--runtime-interface-emulator-address", $"127.0.0.1:{port}", "--runtime-api-address", $"127.0.0.1:{runtimePort}", Function })
			{
				start.ArgumentList.Add(argument);
			}
			var environment = new ExecutionEnvironment(Process.Start(start)!, port);
			for (var attempt = 0; ; attempt++)
			{
				try
				{
					using var probe = new TcpClient();
					await probe.ConnectAsync(IPAddress.Loopback, port);
					return environment;
				}
				catch (SocketException) when (attempt < 100 && !environment._process.HasExited)
				{
					await Task.Delay(50);
				}
				catch (SocketException)
				{
					var log = environment.Log;
					await environment.DisposeAsync();
					throw new InvalidOperationException($"the Lambda Runtime Interface Emulator did not start\n{log}");
				}
			}
		}

		/// <summary>Two ports held at the same time, so that they differ.</summary>
		private static (int, int) FreePorts()
		{
			using var first = new TcpListener(IPAddress.Loopback, 0);
			using var second = new TcpListener(IPAddress.Loopback, 0);
			first.Start();
			second.Start();
			return (((IPEndPoint)first.LocalEndpoint).Port, ((IPEndPoint)second.LocalEndpoint).Port);
		}

		private async Task<string> InvokeTextAsync(string payload)
		{
			using var response = await _client.PostAsync("/2015-03-31/functions/function/invocations", new StringContent(payload, Encoding.UTF8, "application/json"));
			return await response.Content.ReadAsStringAsync();
		}

		/// <summary>Invokes the function with any payload and returns the payload it answers.</summary>
		public async Task<JsonObject> InvokeAsync(string payload)
		{
			var text = await InvokeTextAsync(payload);
			return (text.Length == 0 ? null : JsonNode.Parse(text)) as JsonObject ?? throw new InvalidOperationException($"the function answered '{text}'\n{Log}");
		}

		/// <summary>The log once the INIT phase has failed: the function ended without answering the invocation.</summary>
		public async Task<string> FailedInitAsync()
		{
			var answer = await InvokeTextAsync(Event("GET", "/api/runtime/state", null).ToJsonString());
			if (answer.Contains("statusCode", StringComparison.Ordinal))
			{
				throw new InvalidOperationException($"the function answered {answer}\n{Log}");
			}
			// The output of a process can arrive after its end was answered.
			for (var attempt = 0; attempt < 100 && !Log.Contains("INIT RTDONE(status: error)", StringComparison.Ordinal); attempt++)
			{
				await Task.Delay(50);
			}
			await Task.Delay(50);
			return Log;
		}

		/// <summary>An event of an API Gateway HTTP API or a Function URL ($default stage).</summary>
		public static JsonObject Event(string method, string target, string? body, bool base64 = false)
		{
			var (path, query) = target.Split('?', 2) is { Length: 2 } parts ? (parts[0], parts[1]) : (target, "");
			var entry = new JsonObject
			{
				["version"] = "2.0",
				["routeKey"] = "$default",
				["rawPath"] = path,
				["rawQueryString"] = query,
				["headers"] = new JsonObject { ["content-type"] = "application/json", ["host"] = "function.example" },
				["requestContext"] = new JsonObject
				{
					["accountId"] = "anonymous",
					["domainName"] = "function.example",
					["http"] = new JsonObject { ["method"] = method, ["path"] = path, ["protocol"] = "HTTP/1.1", ["sourceIp"] = "192.0.2.1", ["userAgent"] = "conformance" },
					["requestId"] = Guid.NewGuid().ToString(),
					["routeKey"] = "$default",
					["stage"] = "$default",
				},
				["isBase64Encoded"] = base64,
			};
			if (body is not null)
			{
				entry["body"] = base64 ? Convert.ToBase64String(Encoding.UTF8.GetBytes(body)) : body;
			}
			return entry;
		}

		public async Task<(int Status, JsonObject Body)> SendAsync(JsonObject request)
		{
			var response = await InvokeAsync(request.ToJsonString());
			if (response["statusCode"] is not { } status)
			{
				throw new InvalidOperationException($"the function answered {response.ToJsonString()}\n{Log}");
			}
			var body = response["body"]?.GetValue<string>() ?? "";
			if (response["isBase64Encoded"]?.GetValue<bool>() == true)
			{
				body = Encoding.UTF8.GetString(Convert.FromBase64String(body));
			}
			return (status.GetValue<int>(), body.Length == 0 ? new JsonObject() : JsonNode.Parse(body)!.AsObject());
		}

		public Task<(int Status, JsonObject Body)> PostAsync(string target, string body) => SendAsync(Event("POST", target, body));

		public Task<(int Status, JsonObject Body)> GetAsync(string target) => SendAsync(Event("GET", target, null));

		public async ValueTask DisposeAsync()
		{
			_client.Dispose();
			if (!_process.HasExited)
			{
				_process.Kill(entireProcessTree: true);
			}
			await _process.WaitForExitAsync();
			_process.Dispose();
		}
	}
}
