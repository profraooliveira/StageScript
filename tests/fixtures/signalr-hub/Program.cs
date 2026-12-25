// Hub de teste de `tests/n-signalr.test.ts`. Sem pacotes NuGet: o SignalR vem no ASP.NET Core.
using Microsoft.AspNetCore.SignalR;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.Services.AddSignalR();
var app = builder.Build();
app.MapHub<SalaHub>("/sala");
app.Lifetime.ApplicationStarted.Register(() => Console.WriteLine("PRONTO"));
app.Run();

public record Recibo(int Id, double Total);

public class SalaHub : Hub
{
    public Task Eco(Recibo recibo) => Clients.Caller.SendAsync("Eco", recibo);
    public Recibo Somar(Recibo recibo) => recibo with { Total = recibo.Total + 1 };
    public string Juntar(string a, string b) => a + b;
    public string Token()
    {
        var request = Context.GetHttpContext()!.Request;
        var token = request.Query["access_token"].ToString();
        return token.Length > 0 ? token : request.Headers.Authorization.ToString().Replace("Bearer ", "");
    }
    public void Derrubar() => Context.Abort();
}
