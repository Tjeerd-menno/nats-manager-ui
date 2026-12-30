import { Table } from '@mantine/core';
import type { ReactNode } from 'react';

interface ResourceTableProps {
  children: ReactNode;
  minWidth: number;
  borders?: boolean;
}

// Use the header widths for both loading and populated rows.
export function ResourceTable({ children, minWidth, borders }: Readonly<ResourceTableProps>) {
  return (
    <div className="resource-table">
      <Table
        striped
        highlightOnHover
        withColumnBorders={borders}
        withTableBorder={borders}
        style={{ tableLayout: 'fixed', minWidth, overflowWrap: 'anywhere' }}
      >
        {children}
      </Table>
    </div>
  );
}
