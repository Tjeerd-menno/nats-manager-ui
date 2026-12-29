namespace NatsManager.Application.Modules.Relationships.Models;

public static class ResourceTypeParser
{
    public static bool TryParse(string value, out ResourceType resourceType)
    {
        if (value.Equals("Object", StringComparison.OrdinalIgnoreCase))
        {
            resourceType = ResourceType.ObjectStoreObject;
            return true;
        }

        if (value.Equals("Endpoint", StringComparison.OrdinalIgnoreCase))
        {
            resourceType = ResourceType.ServiceEndpoint;
            return true;
        }

        return Enum.TryParse(value, ignoreCase: true, out resourceType);
    }
}
