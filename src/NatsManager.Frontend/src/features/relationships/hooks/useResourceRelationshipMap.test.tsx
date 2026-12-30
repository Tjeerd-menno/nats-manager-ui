import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { createQueryWrapper } from '../../../test-utils';
import { resourceNode } from '../test-fixtures';
import { useResourceRelationshipMap } from './useResourceRelationshipMap';

it('recenters the map without losing filters and opens only available detail routes', () => {
  const { wrapper: Queries } = createQueryWrapper();
  const { result } = renderHook(() => ({
    map: useResourceRelationshipMap({ environmentId: 'env-1', resourceType: null, resourceId: null }),
    location: useLocation(),
  }), {
    wrapper: ({ children }) => (
      <Queries>
        <MemoryRouter initialEntries={['/?type=Stream&id=old&depth=2']}>{children}</MemoryRouter>
      </Queries>
    ),
  });
  const node = resourceNode({ resourceId: 'orders+pending' });
  act(() => result.current.map.setSelectedNode(node));
  expect(result.current.map.selectedNode).toEqual(node);

  act(() => result.current.map.recenter(node));
  expect(result.current.map.selectedNode).toBeNull();
  expect(result.current.location.pathname).toBe('/environments/env-1/relationships');
  expect(result.current.location.search).toBe('?depth=2&resourceType=Stream&resourceId=orders%2Bpending');

  const mapLocation = result.current.location;
  act(() => result.current.map.openDetails(resourceNode({ detailRoute: null })));
  const staleNode = resourceNode({ environmentId: 'other' });
  act(() => result.current.map.setSelectedNode(staleNode));
  expect(result.current.map.selectedNode).toBeNull();
  act(() => result.current.map.openDetails(staleNode));
  act(() => result.current.map.recenter(staleNode));
  expect(result.current.location).toBe(mapLocation);
  act(() => result.current.map.openDetails(node));
  expect(result.current.location.pathname).toBe(node.detailRoute);
  expect(result.current.location.state).toEqual({ environmentId: node.environmentId });
});
