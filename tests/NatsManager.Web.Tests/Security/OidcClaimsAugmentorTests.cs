using System.Security.Claims;
using NatsManager.Web.Configuration;
using NatsManager.Web.Security;
using Shouldly;

namespace NatsManager.Web.Tests.Security;

public sealed class OidcClaimsAugmentorTests
{
    [Fact]
    public void Apply_WhenProviderSuppliesRoles_ShouldMapAndNormalizeOnceWithoutGrantingDefaults()
    {
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim("sub", "user-42"),
            new Claim("name", "Ada"),
            new Claim("preferred_username", "ada-user"),
            new Claim("roles", "ops  auditor unknown"),
            new Claim("role", "Auditor"),
            new Claim(ClaimTypes.Role, "ReadOnly")
        ], "oidc"));
        var options = new OidcOptions
        {
            RoleMappings = { ["OPS"] = "Operator" },
            DefaultRoles = ["Administrator"]
        };

        OidcClaimsAugmentor.Apply(principal, options);
        OidcClaimsAugmentor.Apply(principal, options);

        principal.Identity!.Name.ShouldBe("Ada");
        principal.FindAll(ClaimTypes.NameIdentifier).Single().Value.ShouldBe("user-42");
        principal.FindAll("DisplayName").Single().Value.ShouldBe("Ada");
        principal.FindAll(OidcClaimsAugmentor.AuthProviderClaimType).Single().Value.ShouldBe("oidc");
        principal.FindAll(ClaimTypes.Role).Select(c => c.Value)
            .ShouldBe(["ReadOnly", "Operator", "Auditor"], ignoreOrder: true);
    }

    [Fact]
    public void Apply_WhenRolesAreAbsent_ShouldUseKnownDefaultsAndPreserveExistingName()
    {
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.Name, "local-name"),
            new Claim("email", "ada@example.com")
        ], "oidc"));

        OidcClaimsAugmentor.Apply(principal, new OidcOptions { DefaultRoles = ["administrator", "invalid"] });

        principal.FindAll(ClaimTypes.Name).Single().Value.ShouldBe("local-name");
        principal.FindFirst("DisplayName")?.Value.ShouldBe("ada@example.com");
        principal.FindAll(ClaimTypes.Role).Single().Value.ShouldBe("Administrator");
        principal.FindFirst(ClaimTypes.NameIdentifier).ShouldBeNull();
    }

    [Fact]
    public void Apply_WhenProviderRolesAreUnknown_ShouldNotFallBackToDefaults()
    {
        var principal = new ClaimsPrincipal(new ClaimsIdentity([new Claim("roles", "external")], "oidc"));

        OidcClaimsAugmentor.Apply(principal, new OidcOptions { DefaultRoles = ["Administrator"] });

        principal.FindAll(ClaimTypes.Role).ShouldBeEmpty();
    }

    [Fact]
    public void Apply_WithoutIdentity_ShouldNotCreateClaims()
    {
        var principal = new ClaimsPrincipal();

        OidcClaimsAugmentor.Apply(principal, new OidcOptions { DefaultRoles = ["Operator"] });

        principal.Claims.ShouldBeEmpty();
    }
}
