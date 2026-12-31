using System.Reflection;
using System.Runtime.CompilerServices;
using Shouldly;

namespace NatsManager.Web.Tests.Architecture;

public sealed class InterfaceDefaultParameterTests
{
    private const string ProductNamespacePrefix = "NatsManager.";

    private static readonly string[] ProductionAssemblyNames =
    [
        "NatsManager.Domain",
        "NatsManager.Application",
        "NatsManager.Infrastructure",
        "NatsManager.Web",
    ];

    [Fact]
    public void InterfaceImplementations_ShouldMatchInterfaceParameterDefaults()
    {
        var types = ProductionAssemblyNames
            .Select(Assembly.Load)
            .SelectMany(assembly => assembly.GetTypes());

        var violations = FindViolations(types);

        violations.ShouldBeEmpty(string.Join(Environment.NewLine, violations));
    }

    [Fact]
    public void FindViolations_ShouldReportImplementationThatDropsInterfaceDefault()
    {
        var fixture = new MismatchedDefaultFixture();

        var violations = FindViolations([fixture.GetType()]);

        violations.Count.ShouldBe(1);
        violations[0].ShouldContain($"{nameof(MismatchedDefaultFixture)}.{nameof(MismatchedDefaultFixture.RunAsync)}(ct)");
        violations[0].ShouldContain("Sonar S1006");
    }

    private static List<string> FindViolations(IEnumerable<Type> types) =>
        types
            .Where(IsScannableClass)
            .SelectMany(type => type.GetInterfaces()
                .Where(IsProductInterface)
                .SelectMany(iface => FindViolations(type, iface)))
            .ToList();

    private static IEnumerable<string> FindViolations(Type type, Type iface)
    {
        var map = type.GetInterfaceMap(iface);

        for (var i = 0; i < map.InterfaceMethods.Length; i++)
        {
            var implMethod = map.TargetMethods[i];
            if (!implMethod.IsPublic || implMethod.DeclaringType?.IsInterface == true)
            {
                continue;
            }

            var ifaceMethod = map.InterfaceMethods[i];
            var ifaceParams = ifaceMethod.GetParameters();
            var implParams = implMethod.GetParameters();

            for (var p = 0; p < ifaceParams.Length; p++)
            {
                if (!DefaultsMatch(ifaceParams[p], implParams[p]))
                {
                    yield return FormatViolation(type, implMethod, implParams[p], iface, ifaceMethod, ifaceParams[p]);
                }
            }
        }
    }

    private static bool IsScannableClass(Type type) =>
        type.IsClass
        && !type.IsAbstract
        && !type.IsDefined(typeof(CompilerGeneratedAttribute), inherit: false);

    private static bool IsProductInterface(Type iface) =>
        iface.Namespace?.StartsWith(ProductNamespacePrefix, StringComparison.Ordinal) == true;

    private static bool DefaultsMatch(ParameterInfo ifaceParam, ParameterInfo implParam) =>
        ifaceParam.HasDefaultValue == implParam.HasDefaultValue
        && (!ifaceParam.HasDefaultValue || Equals(ifaceParam.DefaultValue, implParam.DefaultValue));

    private static string FormatViolation(
        Type type,
        MethodInfo implMethod,
        ParameterInfo implParam,
        Type iface,
        MethodInfo ifaceMethod,
        ParameterInfo ifaceParam) =>
        $"{type.FullName}.{implMethod.Name}({implParam.Name}) vs {iface.FullName}.{ifaceMethod.Name} — "
        + $"expected {DescribeDefault(ifaceParam)}, actual {DescribeDefault(implParam)}. "
        + "Match the interface parameter default value (Sonar S1006).";

    private static string DescribeDefault(ParameterInfo parameter) =>
        parameter.HasDefaultValue
            ? $"default <{parameter.DefaultValue ?? "null"}>"
            : "no default";

    private interface IDefaultedFixture
    {
        Task RunAsync(CancellationToken ct = default);
    }

    private sealed class MismatchedDefaultFixture : IDefaultedFixture
    {
        public Task RunAsync(CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.CompletedTask;
        }
    }
}
