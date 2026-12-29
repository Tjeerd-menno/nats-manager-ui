using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NatsManager.Application.Modules.Relationships.Models;
using Shouldly;

namespace NatsManager.Web.Tests.Relationships;

public sealed class RelationshipMapEndpointTests(NatsManagerWebAppFactory factory)
    : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client = factory.CreateClient();
    private readonly Guid _environmentId = Guid.NewGuid();
    private const string Bounds = "depth=2&maxNodes=12&maxEdges=30&includeInferred=false&includeStale=false";

    [Fact]
    public async Task GetMap_WhenSubjectHasNoSubscriptions_ShouldKeepFocalNodeAndParseFilters()
    {
        var url = $"/api/environments/{_environmentId}/relationships/map?{Bounds}" +
            "&resourceType=subject&resourceId=orders.created&minimumConfidence=medium" +
            "&resourceTypes=Subject,%20Endpoint&relationshipTypes=UsesSubject,PublishesTo&healthStates=Healthy,Unknown";

        var map = await _client.GetFromJsonAsync<JsonElement>(url, TestContext.Current.CancellationToken);

        map.GetProperty("environmentId").GetGuid().ShouldBe(_environmentId);
        map.GetProperty("nodes").EnumerateArray().Single().GetProperty("nodeId").GetString()
            .ShouldBe(ResourceNode.BuildNodeId(_environmentId, ResourceType.Subject, "orders.created"));
        var filters = map.GetProperty("filters");
        filters.GetProperty("depth").GetInt32().ShouldBe(2);
        filters.GetProperty("maxNodes").GetInt32().ShouldBe(12);
        filters.GetProperty("maxEdges").GetInt32().ShouldBe(30);
        filters.GetProperty("includeInferred").GetBoolean().ShouldBeFalse();
        filters.GetProperty("includeStale").GetBoolean().ShouldBeFalse();
        filters.GetProperty("minimumConfidence").GetString().ShouldBe("Medium");
        filters.GetProperty("resourceTypes").Deserialize<string[]>().ShouldBe(["Subject", "ServiceEndpoint"]);
        filters.GetProperty("relationshipTypes").Deserialize<string[]>().ShouldBe(["UsesSubject", "PublishesTo"]);
        filters.GetProperty("healthStates").Deserialize<string[]>().ShouldBe(["Healthy", "Unknown"]);
    }

    [Fact]
    public async Task GetRelationships_WhenStreamDoesNotExist_ShouldIdentifyMissingResource()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await _client.GetAsync(
            $"/api/environments/{_environmentId}/relationships?{Bounds}&type=Stream&id=missing", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        problem.GetProperty("detail").GetString().ShouldBe($"Resource 'Stream:missing' not found in environment {_environmentId}.");
    }

    [Theory]
    [InlineData("resourceId=orders", "resourceType")]
    [InlineData("resourceType=Stream", "resourceId")]
    [InlineData("resourceType=Invalid&resourceId=orders", "resourceType")]
    [InlineData("type=Stream&id=orders&minConfidence=invalid", "minimumConfidence")]
    [InlineData("type=Stream&id=orders&relationshipTypes=Contains,invalid", "relationshipTypes")]
    [InlineData("type=Stream&id=orders&resourceTypes=Consumer,invalid", "resourceTypes")]
    [InlineData("type=Stream&id=orders&healthStates=Healthy,invalid", "healthStates")]
    public async Task GetMap_WhenFilterIsInvalid_ShouldIdentifyField(string query, string field)
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await _client.GetAsync($"/api/environments/{_environmentId}/relationships/map?{Bounds}&{query}", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/problem+json");
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        problem.GetProperty("errors").GetProperty(field).GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task GetMap_WhenLimitsAreOutOfRange_ShouldReportEveryInvalidLimit()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await _client.GetAsync(
            $"/api/environments/{_environmentId}/relationships/map?type=Subject&id=orders" +
            "&depth=4&maxNodes=0&maxEdges=2001&includeInferred=true&includeStale=true", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        problem.GetProperty("errors").EnumerateObject().Select(error => error.Name)
            .ShouldBe(["Depth", "MaxNodes", "MaxEdges"], ignoreOrder: true);
    }
}
