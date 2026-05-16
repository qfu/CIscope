// Minimal subset of GitHub webhook/API shapes we consume.

export interface RawRepository {
  full_name: string;
  private: boolean;
  default_branch: string;
}

export interface RawWorkflowRun {
  id: number;
  name: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  run_attempt: number;
}

export interface RawWorkflowJob {
  id: number;
  run_id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string;
  completed_at: string | null;
  labels: string[];
  run_attempt: number;
}

export interface WorkflowRunEvent {
  action: string;
  workflow_run: RawWorkflowRun;
  repository: RawRepository;
  installation?: { id: number };
}

export interface WorkflowJobEvent {
  action: string;
  workflow_job: RawWorkflowJob;
  repository: RawRepository;
  installation?: { id: number };
}

export interface InstallationEvent {
  action: string;
  installation: { id: number; account: { login: string } };
  repositories?: RawRepository[];
}
