using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;

namespace PrimitiveApplication.Api.Application;

// Probe only: can an Application Module protect the generated endpoints with framework-only authentication?
public sealed class ProbeAuthModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddAuthentication("Probe").AddScheme<AuthenticationSchemeOptions, ProbeHandler>("Probe", null);
		services.AddAuthorization(o => o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAssertion(c => (c.Resource is HttpContext h && HttpMethods.IsOptions(h.Request.Method)) || (c.User.Identity?.IsAuthenticated ?? false)).Build());
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		endpoints.MapGet("/api/probe/anon", () => "anon").AllowAnonymous();
	}
}

public sealed class ProbeHandler(IOptionsMonitor<AuthenticationSchemeOptions> o, ILoggerFactory l, UrlEncoder e) : AuthenticationHandler<AuthenticationSchemeOptions>(o, l, e)
{
	protected override Task<AuthenticateResult> HandleAuthenticateAsync() =>
		Task.FromResult(Request.Headers["X-Probe"] == "ok"
			? AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name, "probe")], "Probe")), "Probe"))
			: AuthenticateResult.NoResult());
}
