import { screen } from '@testing-library/react';
import { Children, isValidElement, type ReactNode } from 'react';
import { renderWithProviders } from '../../../test-utils';
import { ServerMetricsChart } from './ServerMetricsChart';
import { createSnapshot } from '../test-fixtures';

type ServerChartDataPoint = {
  time: string;
  connections: number;
  inMsgsPerSec: number;
  outMsgsPerSec: number;
  inBytesPerSec: number;
  outBytesPerSec: number;
};

function getChartTestIdFromSeriesNames(children: ReactNode): string {
  const names = Children.toArray(children)
    .map((child) => (isValidElement<{ name?: string }>(child) ? child.props.name : undefined))
    .filter((name): name is string => !!name);

  if (names.includes('In bytes/s')) {
    return 'byte-rates-chart';
  }

  if (names.includes('In msgs/s')) {
    return 'message-rates-chart';
  }

  return 'connections-chart';
}

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  LineChart: ({ data, children }: { data: unknown; children: ReactNode }) => (
    <div data-testid={getChartTestIdFromSeriesNames(children)} data-chart={JSON.stringify(data)}>
      {children}
    </div>
  ),
  Line: ({ name }: { name: string }) => <div>{name}</div>,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

describe('ServerMetricsChart', () => {
  it('shows an empty state when no snapshots are available', () => {
    renderWithProviders(<ServerMetricsChart snapshots={[]} />);

    expect(screen.getByText('No monitoring data yet.')).toBeInTheDocument();
  });

  it('shows zero rates and keyboard guidance before a second reading arrives', () => {
    renderWithProviders(<ServerMetricsChart snapshots={[createSnapshot()]} />);
    expect(screen.getByText('In 0 msgs/s')).toBeVisible();
    expect(screen.getByText('Out 0B/s')).toBeVisible();
    expect(screen.getByText(/left and right arrow keys/)).toBeVisible();
    expect(screen.queryByText(/Last available reading/)).not.toBeInTheDocument();
  });

  it('renders connection, message-rate, and byte-rate panels with byte-rate series', () => {
    renderWithProviders(
      <ServerMetricsChart
        snapshots={[
          createSnapshot({
            status: 'Unavailable',
            server: {
              ...createSnapshot().server,
              connections: 9,
            },
          }),
          createSnapshot({
            server: {
              ...createSnapshot().server,
              connections: 4,
              inMsgsPerSec: 10.12,
              outMsgsPerSec: 5.5,
              inBytesPerSec: 2048,
              outBytesPerSec: 1024,
            },
          }),
        ]}
      />
    );

    expect(screen.getByRole('heading', { name: 'Connections' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Message Rates' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Byte Rates' })).toBeInTheDocument();
    expect(screen.getByText(/Last available reading/)).toBeVisible();
    expect(screen.getByText('4')).toBeVisible();
    expect(screen.getByText(`In ${(10.12).toLocaleString()} msgs/s`)).toBeVisible();
    expect(screen.getByText(`Out ${(5.5).toLocaleString()} msgs/s`)).toBeVisible();
    expect(screen.getByText('In 2.0KB/s')).toBeVisible();
    expect(screen.getByText('Out 1.0KB/s')).toBeVisible();
    expect(screen.getByText('In msgs/s')).toBeInTheDocument();
    expect(screen.getByText('Out msgs/s')).toBeInTheDocument();
    expect(screen.getByText('In bytes/s')).toBeInTheDocument();
    expect(screen.getByText('Out bytes/s')).toBeInTheDocument();

    const chartData = JSON.parse(screen.getByTestId('byte-rates-chart').getAttribute('data-chart') ?? '[]') as ServerChartDataPoint[];

    expect(chartData).toHaveLength(2);
    expect(chartData[1]).toEqual(expect.objectContaining({ connections: null, inMsgsPerSec: null, outBytesPerSec: null }));
    expect(chartData[0]).toEqual(expect.objectContaining({
      connections: 4,
      inMsgsPerSec: 10.12,
      outMsgsPerSec: 5.5,
      inBytesPerSec: 2048,
      outBytesPerSec: 1024,
    }));
  });
});
