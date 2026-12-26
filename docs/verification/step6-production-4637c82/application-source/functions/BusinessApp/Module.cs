using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>The Application Module: services, policies (§6.2) and every Application endpoint (§7.1).</summary>
public sealed class BusinessModule : IApplicationModule
{
	private const string CorsPolicy = "application-ui";

	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		var settings = new AuthSettings(configuration);
		services.AddSingleton(settings);
		services.AddSingleton<IStartupFilter, ErrorStartupFilter>();
		services.AddSingleton<Mutator>();
		services.AddSingleton<AuthApi>();
		services.AddSingleton<RegistryApi>();
		services.AddSingleton<CrudApi>();
		services.AddSingleton<UsersApi>();
		services.AddSingleton<CommunicationApi>();
		services.AddSingleton<AggregateApi>();
		services.AddSingleton<InventoryApi>();
		services.AddHostedService<DeployService>();
		services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(settings.Configure);
		services.AddAuthorizationBuilder()
			.AddPolicy("Authenticated", p => p.RequireAuthenticatedUser())
			.AddPolicy("Admin", p => p.RequireAuthenticatedUser().RequireClaim("auth_role", "admin"))
			.AddPolicy("Manager", p => p.RequireAuthenticatedUser().RequireClaim("business_role", "manager"))
			// §6.4: endpoints without authorization metadata (the generated ones) are always denied
			.SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().RequireAssertion(_ => false).Build());
		// §5.5: the UI origin with credentials, only for the Application endpoints (the generated default policy is not changed)
		services.AddCors(options => options.AddPolicy(CorsPolicy, p => p
			.WithOrigins(configuration["Ui:Origin"] ?? "http://localhost:3000").AllowAnyHeader().AllowAnyMethod().AllowCredentials()));
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		var api = endpoints.MapGroup("/api").RequireCors(CorsPolicy);
		var services = endpoints.ServiceProvider;
		services.GetRequiredService<AuthApi>().Map(api);
		services.GetRequiredService<RegistryApi>().Map(api);
		services.GetRequiredService<CrudApi>().Map(api);
		services.GetRequiredService<UsersApi>().Map(api);
		services.GetRequiredService<CommunicationApi>().Map(api);
		services.GetRequiredService<AggregateApi>().Map(api);
		services.GetRequiredService<InventoryApi>().Map(api);
	}

	/// <summary>Application Migration Check: the reasons for which the Deploy of this Build Output would be rejected; read by `migrate` before any DDL (§2.5).</summary>
	public Task<IReadOnlyList<string>> CheckMigrationAsync(ApplicationMigrationContext context, CancellationToken cancellation) =>
		DeployPlan.CheckAsync(context.Connection, context.Transaction, context.Configuration);

	/// <summary>A path id that is not a uuid cannot exist: 404.</summary>
	public static Guid Id(string id) => Guid.TryParse(id, out var uuid) ? uuid : throw AppException.NotFound();
}
