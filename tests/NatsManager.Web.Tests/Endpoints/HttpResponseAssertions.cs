using System.Net;
using System.Text.Json;
using Shouldly;

namespace NatsManager.Web.Tests.Endpoints;

internal static class HttpResponseAssertions
{
    public static async Task ShouldBeConfirmationValidationProblem(this HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        json.RootElement.GetProperty("errors").GetProperty("X-Confirm").EnumerateArray().Single().GetString()
            .ShouldBe("X-Confirm header must be 'true' for destructive operations.");
    }
}
