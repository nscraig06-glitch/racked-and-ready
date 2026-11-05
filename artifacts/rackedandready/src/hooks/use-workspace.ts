import { useGetWorkspace, getGetWorkspaceQueryKey } from '@workspace/api-client-react';

export function useWorkspace() {
  return useGetWorkspace({ query: { queryKey: getGetWorkspaceQueryKey(), refetchInterval: 15000 } });
}

export function isSupervisor(role?: string) {
  return role === 'admin' || role === 'supervisor';
}
