using NatsManager.Application.Common;
using NatsManager.Web.Endpoints;

namespace NatsManager.Web.Presenters;

public sealed class Presenter<T> : IOutputPort<T>
{
    public T? Value { get; private set; }
    public bool IsSuccess { get; private set; }
    public bool IsNotFound { get; private set; }
    public bool IsConflict { get; private set; }
    public bool IsUnauthorized { get; private set; }
    public bool IsForbidden { get; private set; }
    public bool IsUnavailable { get; private set; }
    public string? ErrorMessage { get; private set; }
    public string? ResourceType { get; private set; }
    public string? ResourceId { get; private set; }

    public void Success(T result)
    {
        Value = result;
        IsSuccess = true;
    }

    public void NotFound(string resourceType, string resourceId)
    {
        IsNotFound = true;
        ResourceType = resourceType;
        ResourceId = resourceId;
        ErrorMessage = $"{resourceType} '{resourceId}' not found.";
    }

    public void Conflict(string message)
    {
        IsConflict = true;
        ErrorMessage = message;
    }

    public void Unauthorized(string message)
    {
        IsUnauthorized = true;
        ErrorMessage = message;
    }

    public void Forbidden(string message)
    {
        IsForbidden = true;
        ErrorMessage = message;
    }

    public void Unavailable(string message)
    {
        IsUnavailable = true;
        ErrorMessage = message;
    }

    public IResult ToResult() => this switch
    {
        { IsSuccess: true } => typeof(T) == typeof(Unit) ? Results.Ok() : Results.Ok(Value),
        { IsNotFound: true } => ApiProblemResults.Problem(
            statusCode: StatusCodes.Status404NotFound,
            title: "Not Found",
            detail: ErrorMessage,
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.5",
            extensions: new Dictionary<string, object?>
            {
                ["resourceType"] = ResourceType,
                ["resourceId"] = ResourceId
            }),
        { IsConflict: true } => ApiProblemResults.Conflict(ErrorMessage ?? "The request conflicts with the current resource state."),
        { IsUnauthorized: true } => ApiProblemResults.Unauthorized(ErrorMessage ?? "Authentication is required."),
        { IsForbidden: true } => ApiProblemResults.Forbidden(ErrorMessage ?? "The current user is not allowed to perform this action."),
        { IsUnavailable: true } => ApiProblemResults.Problem(
            statusCode: StatusCodes.Status503ServiceUnavailable,
            title: "Service Unavailable",
            detail: ErrorMessage ?? "The requested resource is temporarily unavailable.",
            type: "https://tools.ietf.org/html/rfc9110#section-15.6.4"),
        _ => Results.Problem("An unexpected error occurred.")
    };

    public IResult ToCreatedResult(string uri) => IsSuccess ? Results.Created(uri, Value) : ToResult();

    public IResult ToCreatedResult(Func<T, string> uriFactory) => IsSuccess ? Results.Created(uriFactory(Value!), Value) : ToResult();

    public IResult ToNoContentResult() => IsSuccess ? Results.NoContent() : ToResult();
}
