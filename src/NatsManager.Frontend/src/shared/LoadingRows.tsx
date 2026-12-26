import { Skeleton, Table, VisuallyHidden } from '@mantine/core';

interface LoadingRowsProps {
  columns: number;
  message?: string;
  rows?: number;
  secondaryColumn?: number;
}

export function LoadingRows({ columns, message = 'Loading…', rows = 5, secondaryColumn }: LoadingRowsProps) {
  return Array.from({ length: rows }, (_, row) => (
    <Table.Tr key={row} h={43}>
      {Array.from({ length: columns }, (_, column) => (
        <Table.Td key={column}>
          {message && row === 0 && column === 0 && <VisuallyHidden role="status">{message}</VisuallyHidden>}
          <Skeleton height={14} width="75%" />
          {column === secondaryColumn && <Skeleton height={12} mt={6} width="55%" />}
        </Table.Td>
      ))}
    </Table.Tr>
  ));
}
