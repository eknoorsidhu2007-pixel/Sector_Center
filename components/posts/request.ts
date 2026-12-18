/** JSON requests from post and moderation components to our API routes. */

export type RequestResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export async function requestJson<T>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown
): Promise<RequestResult<T>> {
  let response: Response;

  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, error: "Couldn't reach the server. Try again." };
  }

  let parsed: unknown = null;

  try {
    parsed = await response.json();
  } catch {
    // Handled below: a failed response without a JSON error gets a generic message.
  }

  if (!response.ok) {
    const error = (parsed as { error?: unknown } | null)?.error;
    return {
      ok: false,
      status: response.status,
      error: typeof error === "string" ? error : "Something went wrong",
    };
  }

  return { ok: true, data: parsed as T };
}
