/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host Conformance, C# Host runner: real PostgreSQL (build.persistence-host-backend)
 *
 *  PAE_PG_CONNECTION = a connection string to an existing PostgreSQL server whose user may CREATE DATABASE (e.g. CI service),
 *  otherwise a throwaway cluster from the host's PostgreSQL binaries (PAE_PG_BIN, else the newest /usr/lib/postgresql/<v>/bin,
 *  else PATH): initdb (trust, 127.0.0.1 only) -> pg_ctl start; as root the server tools run as the 'postgres' user.
 *  Without a reachable PostgreSQL every test fails: an unexecuted runner is never counted as success.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using Npgsql;

namespace PrimitiveAppEditor.PersistenceHostConformance
{
	/// <summary>One PostgreSQL server for the whole test run; each test gets its own database with the Save Data Storage DDL.</summary>
	public sealed class PostgresCluster : IDisposable
	{
		/// <summary>The Save Data Storage DDL of App Editer.md 31. Persistence Host (Save Data Storage (PostgreSQL)), verbatim.</summary>
		public const string SaveDataStorageDdl = @"CREATE SCHEMA IF NOT EXISTS ""registry"";
CREATE SCHEMA IF NOT EXISTS ""logs"";
CREATE TABLE ""logs"".""savedata"" (
	""uuid"" UUID NOT NULL,
	""timestamptz"" TIMESTAMPTZ NOT NULL,
	CONSTRAINT ""pk_core_savedata"" PRIMARY KEY (""uuid"")
);
CREATE TABLE ""registry"".""current"" (
	""uuid"" UUID NOT NULL,
	""saveId"" UUID NOT NULL,
	""key"" TEXT NOT NULL,
	""data"" JSONB NOT NULL,
	CONSTRAINT ""pk_core_current"" PRIMARY KEY (""uuid""),
	CONSTRAINT ""uq_core_current_key"" UNIQUE (""key"")
);
";

		private static int _databases;
		private readonly string? _directory;
		private readonly string? _bin;
		private readonly string _admin;

		public PostgresCluster()
		{
			var given = Environment.GetEnvironmentVariable("PAE_PG_CONNECTION");
			if (!string.IsNullOrEmpty(given))
			{
				_admin = given;
				return;
			}
			_bin = Environment.GetEnvironmentVariable("PAE_PG_BIN") ?? NewestBin();
			_directory = Path.Combine(Path.GetTempPath(), "pae-persistence-" + Guid.NewGuid().ToString("N"));
			Directory.CreateDirectory(_directory);
			var asRoot = Environment.UserName == "root";
			if (asRoot)
			{
				Run("chmod", "711", Path.GetDirectoryName(_directory)!);
				Run("chown", "postgres", _directory);
			}
			var data = Path.Combine(_directory, "data");
			var port = FreePort();
			ServerTool(asRoot, "initdb", "-D", data, "-U", "application", "--auth=trust", "-E", "UTF8", "--no-sync");
			ServerTool(asRoot, "pg_ctl", "-D", data, "-l", Path.Combine(_directory, "postgres.log"), "-w", "-o", $"-p {port} -k {_directory} -c listen_addresses=127.0.0.1", "start");
			_admin = $"Host=127.0.0.1;Port={port};Database=postgres;Username=application;Password=unused";
		}

		/// <summary>A new empty database with the Save Data Storage DDL applied.</summary>
		public NpgsqlDataSource CreateDatabase() => NpgsqlDataSource.Create(CreateDatabaseConnectionString());

		/// <summary>The connection string (with its password) of a new database as in <see cref="CreateDatabase"/>.</summary>
		public string CreateDatabaseConnectionString()
		{
			var name = $"persistence_{Environment.ProcessId}_{Interlocked.Increment(ref _databases)}";
			using (var admin = new NpgsqlConnection(_admin))
			{
				admin.Open();
				using var create = new NpgsqlCommand($"CREATE DATABASE \"{name}\"", admin);
				create.ExecuteNonQuery();
			}
			var builder = new NpgsqlConnectionStringBuilder(_admin) { Database = name, Pooling = false };
			using var connection = new NpgsqlConnection(builder.ConnectionString);
			connection.Open();
			using var ddl = new NpgsqlCommand(SaveDataStorageDdl, connection);
			ddl.ExecuteNonQuery();
			return builder.ConnectionString;
		}

		public void Dispose()
		{
			if (_directory is null)
			{
				return;
			}
			try
			{
				ServerTool(Environment.UserName == "root", "pg_ctl", "-D", Path.Combine(_directory, "data"), "-m", "immediate", "stop");
			}
			catch
			{
				// already stopped
			}
			try
			{
				Directory.Delete(_directory, recursive: true);
			}
			catch
			{
				// best effort
			}
		}

		private static string? NewestBin()
		{
			const string root = "/usr/lib/postgresql";
			if (!Directory.Exists(root))
			{
				return null;
			}
			return Directory.GetDirectories(root)
				.Select(path => (Path: path, Version: int.TryParse(Path.GetFileName(path), out var version) ? version : -1))
				.Where(entry => entry.Version >= 0)
				.OrderByDescending(entry => entry.Version)
				.Select(entry => Path.Combine(entry.Path, "bin"))
				.FirstOrDefault();
		}

		private static int FreePort()
		{
			var listener = new TcpListener(IPAddress.Loopback, 0);
			listener.Start();
			var port = ((IPEndPoint)listener.LocalEndpoint).Port;
			listener.Stop();
			return port;
		}

		private void ServerTool(bool asRoot, string name, params string[] args)
		{
			var tool = _bin is null ? name : Path.Combine(_bin, name);
			if (asRoot)
			{
				Run("runuser", new[] { "-u", "postgres", "--", tool }.Concat(args).ToArray());
			}
			else
			{
				Run(tool, args);
			}
		}

		private static void Run(string file, params string[] args)
		{
			var start = new ProcessStartInfo(file) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
			foreach (var arg in args)
			{
				start.ArgumentList.Add(arg);
			}
			using var process = Process.Start(start) ?? throw new InvalidOperationException($"{file} could not be started");
			var output = process.StandardOutput.ReadToEndAsync();
			var error = process.StandardError.ReadToEndAsync();
			process.WaitForExit();
			if (process.ExitCode != 0)
			{
				throw new InvalidOperationException($"{file} {string.Join(' ', args)} failed ({process.ExitCode}): {output.Result}{error.Result}");
			}
		}
	}
}
