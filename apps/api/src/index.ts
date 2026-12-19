export interface Env {
  // Bindings and secrets will be defined only after the backend design is approved.
}

export default {
  async fetch(request: Request, _env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "kira-api",
        version: "0.1.0",
      });
    }

    return Response.json(
      { error: "Not found" },
      { status: 404 },
    );
  },
} satisfies ExportedHandler<Env>;
