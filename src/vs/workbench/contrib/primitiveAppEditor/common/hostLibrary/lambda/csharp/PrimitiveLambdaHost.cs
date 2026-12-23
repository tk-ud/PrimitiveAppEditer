/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda Host Library, C#: registration (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host, 8. Capability at Host startup)
 *  Boundary: Host Storage Library.md (2. Dependency direction, 4. Host Contract)
 *  Extends host-aspnetcore-csharp. Depends on no concrete Storage Library and not on the AWS SDK of a Storage.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.IO;
using System.Linq;
using Amazon.Lambda.AspNetCoreServer.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.HostLibrary.Lambda
{
	/// <summary>
	/// <code>
	/// builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(primitives));
	/// builder.Services.AddPrimitiveLambdaHost();   // throws outside AWS Lambda
	/// builder.Services.Add...Storage();            // one Storage Library
	/// var app = builder.Build();
	/// await app.LoadPrimitiveHostAsync();          // in the INIT phase; throws: no invocation is processed
	/// app.UseAuthentication(); app.UseAuthorization();
	/// app.MapPrimitiveHost();
	/// await app.RunAsync();
	/// </code>
	/// </summary>
	public static class PrimitiveLambdaHost
	{
		public const string LibraryId = "host-lambda-csharp";

		/// <summary>The Application Definition file inside the deployment package: <c>PrimitiveHost__DefinitionPath</c>.</summary>
		private const string DefinitionPath = "PrimitiveHost:DefinitionPath";

		/// <summary>
		/// Runs the Host registered by <see cref="PrimitiveHost.AddPrimitiveAspNetCoreHost"/> on HTTP API payload 2.0 events, and adds
		/// the capability verification to its Load. Outside AWS Lambda it throws: there is no other server to start instead.
		/// </summary>
		public static IServiceCollection AddPrimitiveLambdaHost(this IServiceCollection services)
		{
			if (services is null)
			{
				throw new ArgumentNullException(nameof(services));
			}
			// Without the function name the hosting package would leave Kestrel in place.
			foreach (var name in new[] { "AWS_LAMBDA_RUNTIME_API", "AWS_LAMBDA_FUNCTION_NAME" })
			{
				if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(name)))
				{
					throw new PrimitiveLambdaHostStartupException($"{name} is not set: this Host runs in AWS Lambda only");
				}
			}
			if (!services.Any(service => service.ServiceType == typeof(PrimitiveHostOptions)))
			{
				throw new PrimitiveLambdaHostStartupException("AddPrimitiveAspNetCoreHost is called before AddPrimitiveLambdaHost");
			}
			services.AddAWSLambdaHosting(LambdaEventSource.HttpApi);
			services.Replace(ServiceDescriptor.Singleton<IServer, LambdaHttpServer>());
			// LoadPrimitiveHostAsync resolves the Definition after it has verified the Storage Port and before the Runtime Load.
			services.Replace(ServiceDescriptor.Singleton(provider =>
			{
				var path = provider.GetRequiredService<IConfiguration>()[DefinitionPath];
				var definition = PrimitiveHostDefinition.Load(string.IsNullOrWhiteSpace(path)
					? provider.GetRequiredService<PrimitiveHostOptions>().DefinitionPath
					: Path.Combine(AppContext.BaseDirectory, path));
				LambdaCapabilities.Verify(definition, provider.GetRequiredService<StorageDescriptor>());
				return definition;
			}));
			return services;
		}
	}

	/// <summary>The Lambda Host did not start, so the execution environment processes no invocation.</summary>
	public sealed class PrimitiveLambdaHostStartupException : Exception
	{
		public PrimitiveLambdaHostStartupException(string message) : base($"{PrimitiveLambdaHost.LibraryId}: {message}")
		{
		}
	}
}
