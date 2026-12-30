import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderWithProviders } from '../../../test-utils';
import { createSnapshot } from '../test-fixtures';
import { ServerMetricsChart } from './ServerMetricsChart';

vi.mock('recharts', async (importOriginal) => {
  const charts = await importOriginal<typeof import('recharts')>();
  return {
    ...charts,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <charts.ResponsiveContainer width={640} height={200}>{children}</charts.ResponsiveContainer>
    ),
  };
});

it('names each focusable chart after its visible heading', () => {
  renderWithProviders(<ServerMetricsChart snapshots={[createSnapshot()]} />);
  const charts = screen.getAllByRole('application');
  expect(charts).toHaveLength(3);
  screen.getAllByRole('heading').forEach((heading, index) => {
    expect(charts[index]).toHaveAccessibleName(heading.textContent ?? '');
    expect(charts[index]).toHaveAttribute('tabindex', '0');
    expect(charts[index]).toHaveAccessibleDescription(/Tap a chart or use the left and right arrow keys/);
  });
});
