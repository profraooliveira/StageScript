export class URLRequest {
  method = "GET";
  data: unknown = null;
  contentType: string | null = null;
  requestHeaders: { name: string; value: string }[] = [];

  constructor(public url: string = "") {}
}
