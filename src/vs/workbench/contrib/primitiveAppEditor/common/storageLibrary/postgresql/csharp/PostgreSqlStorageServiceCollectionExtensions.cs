/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Storage Library, C#: registration (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.3 Storage Library: public registration API)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.IO;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace PrimitiveAppEditor.Storage.PostgreSql
{
	public static class PostgreSqlStorageServiceCollectionExtensions
	{
		/// <summary>
		/// Registers <see cref="ISaveDataStorage"/>, <see cref="IStateReader"/> and <see cref="StorageDescriptor"/> on PostgreSQL. The
		/// Application / Deploy supplies the connection string as <c>ConnectionStrings__Application</c>; without a valid one the
		/// Storage cannot be created and there is no other Storage to use instead.
		/// </summary>
		public static IServiceCollection AddPrimitivePostgreSqlStorage(this IServiceCollection services)
		{
			if (services is null)
			{
				throw new ArgumentNullException(nameof(services));
			}
			services.AddSingleton(provider => new PostgreSqlStorage(
				CreateDataSource(provider.GetRequiredService<IConfiguration>().GetConnectionString("Application")),
				() => PostgreSqlTableLayout.Load(Path.Combine(AppContext.BaseDirectory, PostgreSqlTableLayout.DefinitionFile))));
			services.AddSingleton<ISaveDataStorage>(provider => provider.GetRequiredService<PostgreSqlStorage>());
			services.AddSingleton<IStateReader>(provider => provider.GetRequiredService<PostgreSqlStorage>());
			services.AddSingleton(PostgreSqlStorage.Descriptor);
			return services;
		}

		private static NpgsqlDataSource CreateDataSource(string? connectionString)
		{
			if (string.IsNullOrWhiteSpace(connectionString))
			{
				throw new InvalidOperationException("postgresql: ConnectionStrings__Application is not set");
			}
			try
			{
				return NpgsqlDataSource.Create(connectionString);
			}
			catch (Exception)
			{
				// The original message can quote the connection string, so it is not passed on.
				throw new InvalidOperationException("postgresql: ConnectionStrings__Application is not a valid connection string");
			}
		}
	}
}
