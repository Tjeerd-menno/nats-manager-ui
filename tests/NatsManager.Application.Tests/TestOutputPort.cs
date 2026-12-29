using NatsManager.Application.Common;

namespace NatsManager.Application.Tests;

public sealed class TestOutputPort<T> : IOutputPort<T>
{
    public T? Value { get; private set; }
    public bool IsSuccess { get; private set; }
    public bool IsNotFound { get; private set; }
    public bool IsConflict { get; private set; }
    public bool IsUnauthorized { get; private set; }
    public bool IsForbidden { get; private set; }
    public bool IsUnavailable { get; private set; }

    public void Success(T result)
    {
        Value = result;
        IsSuccess = true;
    }

    public void NotFound(string resourceType, string resourceId)
    {
        IsNotFound = true;
    }

    public void Conflict(string message)
    {
        IsConflict = true;
    }

    public void Unauthorized(string message)
    {
        IsUnauthorized = true;
    }

    public void Forbidden(string message)
    {
        IsForbidden = true;
    }

    public void Unavailable(string message)
    {
        IsUnavailable = true;
    }
}
