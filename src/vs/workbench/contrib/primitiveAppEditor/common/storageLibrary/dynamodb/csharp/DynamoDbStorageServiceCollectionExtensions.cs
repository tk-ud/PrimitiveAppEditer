/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - DynamoDB Storage Library, C#: registration (library.storage-dynamodb-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5.1 configuration, public registration API)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Linq;
using Amazon.DynamoDBv2;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace PrimitiveAppEditor.Storage.DynamoDb
{
	public static class DynamoDbStorageServiceCollectionExtensions
	{
		private const string Section = "PrimitiveStorage:DynamoDb";

		/// <summary>
		/// Registers <see cref="ISaveDataStorage"/>, <see cref="IStateReader"/> and <see cref="StorageDescriptor"/> on DynamoDB. The
		/// Application supplies the table names as <c>PrimitiveStorage__DynamoDb__CurrentTable</c> / <c>__LogTable</c> / <c>__RowsTable</c>
		/// and, for an emulator only, <c>__ServiceUrl</c>. The region and the credentials come from the default chain of the AWS SDK.
		/// Without all three names the Storage cannot be created and there is no other Storage to use instead.
		/// </summary>
		public static IServiceCollection AddPrimitiveDynamoDbStorage(this IServiceCollection services)
		{
			if (services is null)
			{
				throw new ArgumentNullException(nameof(services));
			}
			services.AddSingleton(provider => Create(provider.GetRequiredService<IConfiguration>().GetSection(Section)));
			services.AddSingleton<ISaveDataStorage>(provider => provider.GetRequiredService<DynamoDbStorage>());
			services.AddSingleton<IStateReader>(provider => provider.GetRequiredService<DynamoDbStorage>());
			services.AddSingleton(DynamoDbStorage.Descriptor);
			return services;
		}

		private static DynamoDbStorage Create(IConfiguration configuration)
		{
			var missing = new[] { "CurrentTable", "LogTable", "RowsTable" }.Where(name => string.IsNullOrWhiteSpace(configuration[name])).ToArray();
			if (missing.Length > 0)
			{
				throw new InvalidOperationException($"dynamodb: {string.Join(", ", missing.Select(name => $"PrimitiveStorage__DynamoDb__{name}"))} is not set");
			}
			var tables = new DynamoDbTables(configuration["CurrentTable"]!, configuration["LogTable"]!, configuration["RowsTable"]!);
			var serviceUrl = configuration["ServiceUrl"];
			if (string.IsNullOrWhiteSpace(serviceUrl))
			{
				return new DynamoDbStorage(CreateClient(new AmazonDynamoDBConfig()), tables);
			}
			if (!Uri.TryCreate(serviceUrl, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
			{
				throw new InvalidOperationException("dynamodb: PrimitiveStorage__DynamoDb__ServiceUrl is not an http(s) URL");
			}
			return new DynamoDbStorage(CreateClient(new AmazonDynamoDBConfig { ServiceURL = serviceUrl }), tables);
		}

		private static AmazonDynamoDBClient CreateClient(AmazonDynamoDBConfig configuration)
		{
			try
			{
				return new AmazonDynamoDBClient(configuration);
			}
			catch (Exception)
			{
				// The original message can name the profile or the endpoint, so it is not passed on.
				throw new InvalidOperationException("dynamodb: the AWS client cannot be created: no region (AWS_REGION) or an invalid AWS configuration");
			}
		}
	}
}
