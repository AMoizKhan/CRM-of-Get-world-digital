export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  designation: string | null;
  department: string | null;
  status: string;
  roleId: string;
  role: string;
  permissions: string[];
  timezone: string;
};

export type ActionResult = {
  ok: boolean;
  error?: string;
  id?: string;
  message?: string;
  fieldErrors?: Record<string, string[]>;
};
