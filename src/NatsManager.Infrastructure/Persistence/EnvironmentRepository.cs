using Microsoft.EntityFrameworkCore;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Common.Errors;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Infrastructure.Persistence;

public sealed class EnvironmentRepository(AppDbContext dbContext) : IEnvironmentRepository
{
    public async Task<Environment?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await dbContext.Environments.FindAsync([id], cancellationToken);
    }

    public async Task<(IReadOnlyList<Environment> Items, int TotalCount)> GetPagedAsync(
        int page,
        int pageSize,
        string? search = null,
        string? sortBy = null,
        bool sortDescending = false,
        IReadOnlyCollection<Guid>? restrictToIds = null,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.Environments.AsNoTracking().AsQueryable();

        if (restrictToIds is not null)
        {
            query = query.Where(e => restrictToIds.Contains(e.Id));
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(e =>
                EF.Functions.Like(e.Name, $"%{term}%") ||
                EF.Functions.Like(e.Description, $"%{term}%"));
        }

        var totalCount = await query.CountAsync(cancellationToken);

        query = sortBy?.ToLowerInvariant() switch
        {
            "name" => sortDescending ? query.OrderByDescending(e => e.Name) : query.OrderBy(e => e.Name),
            "status" => sortDescending ? query.OrderByDescending(e => e.ConnectionStatus) : query.OrderBy(e => e.ConnectionStatus),
            "createdat" => sortDescending ? query.OrderByDescending(e => e.CreatedAt) : query.OrderBy(e => e.CreatedAt),
            "updatedat" => sortDescending ? query.OrderByDescending(e => e.UpdatedAt) : query.OrderBy(e => e.UpdatedAt),
            _ => query.OrderBy(e => e.Name)
        };

        var items = await query
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task AddAsync(Environment environment, CancellationToken cancellationToken = default)
    {
        await dbContext.Environments.AddAsync(environment, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task UpdateAsync(Environment environment, CancellationToken cancellationToken = default)
    {
        // Preserve the tracked change set so unrelated edits cannot undo an administrator's changes.
        var entry = dbContext.Entry(environment);
        if (entry.State == EntityState.Detached)
        {
            dbContext.Environments.Update(environment);
        }
        else if (entry.Property(e => e.ServerUrl).IsModified ||
                 entry.Property(e => e.CredentialType).IsModified ||
                 entry.Property(e => e.CredentialReference).IsModified)
        {
            // A probe may have succeeded since the editor loaded Unknown/null. Persist the reset even then.
            entry.Property(e => e.ConnectionStatus).IsModified = true;
            entry.Property(e => e.LastSuccessfulContact).IsModified = true;
        }

        await SaveExistingAsync(cancellationToken);
    }

    public async Task<bool> TryUpdateHealthAsync(Environment environment, DateTimeOffset expectedUpdatedAt, CancellationToken cancellationToken = default)
    {
        // A manual check loads a tracked entity. A later audit save must not replay a rejected update.
        dbContext.Entry(environment).State = EntityState.Detached;
        return await dbContext.Environments
            .Where(e => e.Id == environment.Id && e.UpdatedAt == expectedUpdatedAt &&
                e.IsEnabled == environment.IsEnabled && e.ServerUrl == environment.ServerUrl &&
                e.CredentialType == environment.CredentialType && e.CredentialReference == environment.CredentialReference)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(e => e.ConnectionStatus, environment.ConnectionStatus)
                .SetProperty(e => e.LastSuccessfulContact, environment.LastSuccessfulContact)
                .SetProperty(e => e.UpdatedAt, environment.UpdatedAt), cancellationToken) == 1;
    }

    public async Task DeleteAsync(Environment environment, CancellationToken cancellationToken = default)
    {
        dbContext.Environments.Remove(environment);
        await SaveExistingAsync(cancellationToken);
    }

    private async Task SaveExistingAsync(CancellationToken cancellationToken)
    {
        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConflictException("The environment was deleted or its connection settings changed. Reload it before retrying.");
        }
    }

    public async Task<bool> ExistsWithNameAsync(string name, Guid? excludeId = null, CancellationToken cancellationToken = default)
    {
        return await dbContext.Environments
            .AnyAsync(e => e.Name == name && (excludeId == null || e.Id != excludeId), cancellationToken);
    }

    public async Task<IReadOnlyList<Environment>> GetEnabledAsync(CancellationToken cancellationToken = default)
    {
        return await dbContext.Environments
            .AsNoTracking()
            .Where(e => e.IsEnabled)
            .OrderBy(e => e.Name)
            .ToListAsync(cancellationToken);
    }
}
