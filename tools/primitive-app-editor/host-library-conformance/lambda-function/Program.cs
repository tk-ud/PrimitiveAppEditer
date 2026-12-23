/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the Lambda function under test (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host, 11. Verification)
 *
 *  The Application part is only registrations. The PAE_TEST_ variables choose them; nothing here is part of a Library.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.HostLibrary.Lambda;
using PrimitiveAppEditor.LambdaFunction;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.DynamoDb;
using PrimitiveApplication.Api;

string? Test(string name) => Environment.GetEnvironmentVariable($"PAE_TEST_{name}");

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
{
	["Save"] = Save.EvaluateArguments,
	["Load"] = Load.EvaluateArguments,
	["Set"] = Set.EvaluateArguments,
	["Linear"] = Linear.EvaluateArguments,
}));
builder.Services.AddPrimitiveLambdaHost();
if (Test("REFERENCE") is { } address)
{
	var storage = new ReferenceStorageClient(address);
	var parts = Test("PARTS")!.Split(',');
	if (parts.Contains("save_data"))
	{
		builder.Services.AddSingleton<ISaveDataStorage>(storage);
	}
	if (parts.Contains("state_reader"))
	{
		builder.Services.AddSingleton<IStateReader>(storage);
	}
	if (parts.Contains("descriptor"))
	{
		builder.Services.AddSingleton(new StorageDescriptor(Test("STORAGE")!, Test("CAPABILITIES")!.Split(',', StringSplitOptions.RemoveEmptyEntries)));
	}
}
else
{
	builder.Services.AddPrimitiveDynamoDbStorage();
}
if (Test("NAMED_SCOPE") is not null)
{
	builder.Services.AddSingleton<IPersistenceScopeProvider, QueryScope>();
}
builder.Services.AddAuthentication("cookie").AddCookie("cookie", options => options.Events.OnRedirectToLogin = context =>
{
	context.Response.StatusCode = StatusCodes.Status401Unauthorized;
	return System.Threading.Tasks.Task.CompletedTask;
});
builder.Services.AddAuthorization(options => options.FallbackPolicy = Test("AUTHENTICATED") is null ? null : new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

var app = builder.Build();
await app.LoadPrimitiveHostAsync();
app.UseAuthentication();
app.UseAuthorization();
app.MapPrimitiveHost();
await app.RunAsync();

/// <summary>The Application's decision in the tests: the scope is the query parameter user.</summary>
internal sealed class QueryScope : IPersistenceScopeProvider
{
	public string? GetScope(HttpContext context) => context.Request.Query["user"].FirstOrDefault();
}
