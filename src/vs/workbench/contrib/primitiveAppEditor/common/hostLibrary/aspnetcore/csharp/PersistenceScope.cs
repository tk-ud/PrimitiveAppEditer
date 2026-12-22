/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: Persistence Scope (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Persistence Host)
 *  Boundary: App Editer.md (31. Persistence Host: Persistence Scope)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PrimitiveAppEditor.PersistenceHost
{
	/// <summary>Persistence Scope Mode (one per Deploy, decided by the Application).</summary>
	public enum PersistenceScopeMode
	{
		/// <summary>One Save Data space for the whole Application: stored key = the Binding's key (default).</summary>
		Application,

		/// <summary>The Application registered a scope provider: stored key = scope + "/" + the Binding's key.</summary>
		Named,
	}

	/// <summary>
	/// The Persistence Scope of a Storage Operation. In <see cref="PersistenceScopeMode.Named"/> mode <see cref="Scope"/> is what the
	/// Application decided (null when it decided none); Core never infers it from authentication data.
	/// </summary>
	public sealed class PersistenceScope
	{
		/// <summary>A named scope: <c>[A-Za-z0-9_.-]{1,64}</c> (never contains "/").</summary>
		private static readonly Regex Pattern = new Regex("^[A-Za-z0-9_.-]{1,64}\\z", RegexOptions.CultureInvariant);

		private PersistenceScope(PersistenceScopeMode mode, string? scope)
		{
			Mode = mode;
			Scope = scope;
		}

		/// <summary>The application scope: keys are stored as they are.</summary>
		public static PersistenceScope Application { get; } = new PersistenceScope(PersistenceScopeMode.Application, null);

		/// <summary>A named scope (null / invalid = no scope: every Request is refused, never the application scope).</summary>
		public static PersistenceScope Named(string? scope) => new PersistenceScope(PersistenceScopeMode.Named, scope);

		public PersistenceScopeMode Mode { get; }

		public string? Scope { get; }

		/// <summary>True when <paramref name="scope"/> is a valid named scope.</summary>
		public static bool IsValid(string? scope) => scope is not null && Pattern.IsMatch(scope);

		/// <summary>True when Requests can be performed: application mode, or named mode with a valid scope.</summary>
		public bool IsResolved => Mode == PersistenceScopeMode.Application || IsValid(Scope);

		/// <summary>
		/// The <c>registry.current.key</c> of the Binding's <paramref name="key"/>: the key itself (application), scope + "/" + key
		/// (named), or null when named mode has no valid scope.
		/// </summary>
		public string? StoredKey(string key)
		{
			if (key is null)
			{
				throw new ArgumentNullException(nameof(key));
			}
			return Mode == PersistenceScopeMode.Application ? key : IsValid(Scope) ? Scope + "/" + key : null;
		}
	}

	/// <summary>The Persistence Results (one per Request, Request Order) and the Diagnostics of refused Requests.</summary>
	public sealed class PersistenceHostOutcome
	{
		public PersistenceHostOutcome(IReadOnlyList<JsonObject> results, IReadOnlyList<JsonObject> diagnostics)
		{
			Results = results;
			Diagnostics = diagnostics;
		}

		public IReadOnlyList<JsonObject> Results { get; }

		public IReadOnlyList<JsonObject> Diagnostics { get; }
	}
}
