import { get, post } from './http';
import type { Workflow, WorkflowGraphJSON } from './types';

export const workflowApi = {
  list: (spaceId: number) =>
    get<Workflow[]>(`/workflow/list?space_id=${spaceId}`),
  detail: (workflowId: number) =>
    get<Workflow>(`/workflow/detail?workflow_id=${workflowId}`),
  create: (payload: { space_id: number; name: string; description: string }) =>
    post<Workflow>('/workflow/create', payload),
  update: (payload: {
    workflow_id: number;
    name?: string;
    description?: string;
    graph?: WorkflowGraphJSON;
  }) => post<Workflow>('/workflow/update', payload),
  publish: (workflowId: number) =>
    post<Workflow>('/workflow/publish', { workflow_id: workflowId }),
  remove: (workflowId: number) =>
    post<null>('/workflow/delete', { workflow_id: workflowId }),
};
