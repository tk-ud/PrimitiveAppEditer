/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda Host Library, C#: the entry of an invocation (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host: event source, authorization)
 *  Boundary: App Editer.md (31. Backend Runtime Host, 31. Persistence Host: the HTTP contract)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.IO;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.Lambda.AspNetCoreServer.Hosting.Internal;
using Amazon.Lambda.Core;
using Amazon.Lambda.RuntimeSupport;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Http.Features.Authentication;
using Microsoft.Extensions.DependencyInjection;

namespace PrimitiveAppEditor.HostLibrary.Lambda
{
	/// <summary>
	/// Passes HTTP API payload 2.0 events (API Gateway HTTP API and Function URL) to the ASP.NET Core pipeline of the Application. Any
	/// other event is answered with 400 and reaches neither the pipeline nor the Runtime.
	/// </summary>
	internal sealed class LambdaHttpServer : APIGatewayHttpApiV2LambdaRuntimeSupportServer
	{
		public LambdaHttpServer(IServiceProvider services) : base(services)
		{
		}

		protected override HandlerWrapper CreateHandlerWrapper(IServiceProvider services)
		{
			var pipeline = new Pipeline(services);
			var serializer = services.GetRequiredService<ILambdaSerializer>();
			return HandlerWrapper.GetHandlerWrapper(async (Stream input, ILambdaContext context) =>
			{
				using var payload = new MemoryStream();
				await input.CopyToAsync(payload).ConfigureAwait(false);
				var output = new MemoryStream();
				if (Invalid(payload.GetBuffer().AsMemory(0, (int)payload.Length)) is { } reason)
				{
					await JsonSerializer.SerializeAsync(output, Refusal(reason)).ConfigureAwait(false);
				}
				else
				{
					payload.Position = 0;
					var request = serializer.Deserialize<APIGatewayHttpApiV2ProxyRequest>(payload);
					serializer.Serialize(await pipeline.FunctionHandlerAsync(request, context).ConfigureAwait(false), output);
				}
				output.Position = 0;
				return output;
			});
		}

		/// <summary>Why the event is not an HTTP request of payload 2.0, or null.</summary>
		private static string? Invalid(ReadOnlyMemory<byte> payload)
		{
			try
			{
				using var document = JsonDocument.Parse(payload);
				var root = document.RootElement;
				if (Text(root, "version") != "2.0")
				{
					return "The event is not an HTTP API event of payload format 2.0.";
				}
				return Text(root, "rawPath") is { } path && path.StartsWith('/') && Member(root, "requestContext") is { } context && Member(context, "http") is { } http && Text(http, "method") is { Length: > 0 }
					? null
					: "The event of payload format 2.0 is not an HTTP request (rawPath, requestContext.http.method).";
			}
			catch (Exception error) when (error is JsonException or InvalidOperationException)
			{
				// InvalidOperationException: a text that is not valid Unicode.
				return "The event is not valid JSON.";
			}
		}

		private static JsonElement? Member(JsonElement element, string name)
			=> element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) ? value : null;

		private static string? Text(JsonElement element, string name)
			=> Member(element, name) is { ValueKind: JsonValueKind.String } value ? value.GetString() : null;

		/// <summary>A response both payload formats have in common.</summary>
		private static JsonObject Refusal(string reason) => new JsonObject
		{
			["statusCode"] = StatusCodes.Status400BadRequest,
			["headers"] = new JsonObject { ["Content-Type"] = "application/problem+json" },
			["body"] = new JsonObject
			{
				["title"] = "Unsupported Lambda event.",
				["status"] = StatusCodes.Status400BadRequest,
				["detail"] = reason,
			}.ToJsonString(),
			["isBase64Encoded"] = false,
		};

		private sealed class Pipeline : APIGatewayHttpApiV2MinimalApi
		{
			public Pipeline(IServiceProvider services) : base(services)
			{
			}

			/// <summary>
			/// The path is rawPath as it is: the package would remove a leading stage name, even where it is only the beginning of the
			/// first segment. An Application behind a stage or a base path configures it (UsePathBase).
			/// </summary>
			protected override void PostMarshallRequestFeature(IHttpRequestFeature request, APIGatewayHttpApiV2ProxyRequest lambdaRequest, ILambdaContext lambdaContext)
			{
				request.PathBase = string.Empty;
				request.Path = PathString.FromUriComponent(lambdaRequest.RawPath).Value!;
				base.PostMarshallRequestFeature(request, lambdaRequest, lambdaContext);
			}

			/// <summary>
			/// The package makes the caller of an API Gateway authorizer or of IAM an authenticated user. Only the authentication the
			/// Application registers may do so; it finds the authorizer in the request object of HttpContext.Items.
			/// </summary>
			protected override void PostMarshallHttpAuthenticationFeature(IHttpAuthenticationFeature authentication, APIGatewayHttpApiV2ProxyRequest lambdaRequest, ILambdaContext lambdaContext)
			{
				authentication.User = new ClaimsPrincipal(new ClaimsIdentity());
				base.PostMarshallHttpAuthenticationFeature(authentication, lambdaRequest, lambdaContext);
			}
		}
	}
}
