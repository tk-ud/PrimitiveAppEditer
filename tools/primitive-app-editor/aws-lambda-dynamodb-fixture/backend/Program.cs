/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, the Lambda function (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host, 10. external Build fixture)
 *
 *  Application code: the registration of the Host and the Storage, and who may call it. The Host reads what to run from
 *  application.definition.json.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.Lambda.AspNetCoreServer;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.HostLibrary.Lambda;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.Storage.DynamoDb;

var builder = WebApplication.CreateBuilder(args);

// The executors the backend Bindings use.
builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
{
	["Linear"] = Linear.EvaluateArguments,
	["Load"] = Load.EvaluateArguments,
	["Save"] = Save.EvaluateArguments,
}));
builder.Services.AddPrimitiveLambdaHost();
builder.Services.AddPrimitiveDynamoDbStorage();

// Every request needs a caller that API Gateway or the Function URL has verified.
builder.Services.AddAuthentication(AuthorizerAuthentication.Scheme).AddScheme<AuthenticationSchemeOptions, AuthorizerAuthentication>(AuthorizerAuthentication.Scheme, null);
builder.Services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

var app = builder.Build();
await app.LoadPrimitiveHostAsync();
app.UseAuthentication();
app.UseAuthorization();
app.MapPrimitiveHost();
await app.RunAsync();

/// <summary>
/// The user is the caller in the authorizer of the event: the subject of a JWT authorizer (HTTP API), or an IAM caller (Function URL
/// with AuthType AWS_IAM). AWS sets it, not the client. Without an authorizer there is no user, so the request is refused.
/// </summary>
internal sealed class AuthorizerAuthentication : AuthenticationHandler<AuthenticationSchemeOptions>
{
	public new const string Scheme = "Authorizer";

	public AuthorizerAuthentication(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder) : base(options, logger, encoder)
	{
	}

	protected override Task<AuthenticateResult> HandleAuthenticateAsync()
	{
		var authorizer = (Context.Items[AbstractAspNetCoreFunction.LAMBDA_REQUEST_OBJECT] as APIGatewayHttpApiV2ProxyRequest)?.RequestContext?.Authorizer;
		var name = authorizer?.Jwt?.Claims is { } claims && claims.TryGetValue("sub", out var subject) ? subject : authorizer?.IAM?.UserId;
		return Task.FromResult(string.IsNullOrEmpty(name)
			? AuthenticateResult.NoResult()
			: AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, name) }, Scheme)), Scheme)));
	}
}
