using System.Text.Json.Nodes;

namespace ServiceTimer.Controls;

/// <summary>The live timer behind the timer page, the compact view and the kiosk menu.</summary>
public sealed class TimerSession(IKioskConnection kiosk)
{
    private bool busy;
    private long requested, applied;

    public TimerState? Timer { get; private set; }
    public bool SwitchingCues { get; private set; }
    public event Action? Changed;

    public async Task RefreshAsync()
    {
        if (busy) return;
        var asked = ++requested;
        var answer = new TimerState(await kiosk.GetAsync("timer"));
        // A slow poll can still update the clock while a newer one is pending,
        // but must never replace a later answer or a command.
        if (asked <= applied) return;
        applied = asked;
        Apply(answer);
    }

    /// <summary>
    /// Sends one command at a time. It carries the revision on screen, so the
    /// kiosk refuses it when somebody else was faster.
    /// </summary>
    public async Task SendAsync(string action, JsonObject? arguments = null)
    {
        if (busy || Timer is not { } timer) return;
        busy = true;
        applied = ++requested;
        try { Apply(new TimerState(await kiosk.PostAsync("timer", timer.Command(action, arguments)))); }
        catch (KioskException error) when (error.Status == 409)
        {
            // Keep commands blocked until the operator can see what changed.
            Apply(new TimerState(await kiosk.GetAsync("timer")));
            throw;
        }
        finally { busy = false; }
    }

    public Task ToggleAsync() => SendAsync(Timer?.Running == true ? "pause" : "start");

    // Both window sizes share this request. Keep playback and emergency
    // controls responsive while waiting for the kiosk's next snapshot.
    public async Task SwitchCuesAsync()
    {
        if (SwitchingCues || Timer?.Automation is not { } cues) return;
        SwitchingCues = true;
        try
        {
            Changed?.Invoke();
            await kiosk.PostAsync("cues/enabled", cues.Toggle());
            await RefreshAsync();
        }
        finally
        {
            SwitchingCues = false;
            Changed?.Invoke();
        }
    }
    public Task MoveAsync(int step) => JumpAsync((Timer?.Index ?? 0) + step);
    public Task JumpAsync(int index) => SendAsync("jump", new JsonObject { ["index"] = index });

    /// <summary>Runs the action of a keyboard shortcut.</summary>
    public Task ShortcutAsync(string action) => action switch
    {
        "back" => MoveAsync(-1),
        "next" => MoveAsync(1),
        _ => SendAsync(action),
    };

    private void Apply(TimerState timer)
    {
        Timer = timer;
        Changed?.Invoke();
    }
}
