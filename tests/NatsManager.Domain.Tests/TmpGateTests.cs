namespace NatsManager.Domain.Tests;

public class TmpGateTests
{
    [Xunit.Fact]
    public void FailsOnPurpose() => throw new System.InvalidOperationException("on purpose");
}
