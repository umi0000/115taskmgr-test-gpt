export class ApiError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 500 | 502,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function jsonError(error: unknown): Response {
  if (error instanceof ApiError) {
    return Response.json(
      { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) },
      { status: error.status },
    );
  }

  console.error(error);
  return Response.json({ code: "internal_error", message: "服务器暂时无法完成请求" }, { status: 500 });
}
