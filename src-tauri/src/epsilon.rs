use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpsilonDesktopSnapshot {
    active_application: Option<String>,
    active_window_title: Option<String>,
    battery_percent: Option<u8>,
    charging: Option<bool>,
    wifi_connected: Option<bool>,
    wifi_name: Option<String>,
    captured_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpsilonActiveWindowContext {
    active_application: Option<String>,
    active_window_title: Option<String>,
    accessible_text: Option<String>,
    image_png_base64: Option<String>,
    image_width: Option<u32>,
    image_height: Option<u32>,
    captured_at_ms: u64,
    native_error: Option<String>,
}

#[tauri::command]
pub fn epsilon_get_desktop_snapshot() -> Result<EpsilonDesktopSnapshot, String> {
    platform::read_snapshot()
}

#[tauri::command]
pub fn epsilon_read_active_window_context(
    include_image: bool,
    include_accessibility_text: bool,
    expected_application: Option<String>,
) -> Result<EpsilonActiveWindowContext, String> {
    platform::read_active_window_context(
        include_image,
        include_accessibility_text,
        expected_application.as_deref(),
    )
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{now_millis, EpsilonActiveWindowContext, EpsilonDesktopSnapshot};
    use serde::Deserialize;
    use std::{
        ffi::c_void,
        path::Path,
        process::Command,
        sync::{Mutex, OnceLock},
        time::{Duration, Instant},
    };

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const MAX_POWERSHELL_OUTPUT_BYTES: usize = 12 * 1024 * 1024;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct SystemPowerStatus {
        ACLineStatus: u8,
        BatteryFlag: u8,
        BatteryLifePercent: u8,
        SystemStatusFlag: u8,
        BatteryLifeTime: u32,
        BatteryFullLifeTime: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowTextLengthW(hwnd: isize) -> i32;
        fn GetWindowTextW(hwnd: isize, text: *mut u16, maximum: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: isize, process_id: *mut u32) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit_handle: i32, process_id: u32) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            process: *mut c_void,
            flags: u32,
            path: *mut u16,
            size: *mut u32,
        ) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
        fn GetSystemPowerStatus(status: *mut SystemPowerStatus) -> i32;
    }

    #[derive(Clone)]
    struct WifiSnapshot {
        connected: Option<bool>,
        name: Option<String>,
    }

    struct WifiCache {
        captured_at: Option<Instant>,
        snapshot: WifiSnapshot,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PowerShellWindowContext {
        accessible_text: Option<String>,
        image_png_base64: Option<String>,
        image_width: Option<u32>,
        image_height: Option<u32>,
        error: Option<String>,
    }

    static WIFI_CACHE: OnceLock<Mutex<WifiCache>> = OnceLock::new();

    pub fn read_snapshot() -> Result<EpsilonDesktopSnapshot, String> {
        let (_, active_application, active_window_title) = foreground_window();
        let (battery_percent, charging) = power_status();
        let wifi = cached_wifi_status();
        Ok(EpsilonDesktopSnapshot {
            active_application,
            active_window_title,
            battery_percent,
            charging,
            wifi_connected: wifi.connected,
            wifi_name: wifi.name,
            captured_at_ms: now_millis(),
        })
    }

    pub fn read_active_window_context(
        include_image: bool,
        include_accessibility_text: bool,
        expected_application: Option<&str>,
    ) -> Result<EpsilonActiveWindowContext, String> {
        let (hwnd, active_application, active_window_title) = foreground_window();
        if hwnd == 0 {
            return Err("No foreground window is available.".to_string());
        }
        if let (Some(expected), Some(actual)) = (expected_application, active_application.as_deref()) {
            if !expected.trim().eq_ignore_ascii_case(actual.trim()) {
                return Err("The foreground application changed before the privacy-checked capture began. Try again.".to_string());
            }
        }
        if !include_image && !include_accessibility_text {
            return Ok(EpsilonActiveWindowContext {
                active_application,
                active_window_title,
                accessible_text: None,
                image_png_base64: None,
                image_width: None,
                image_height: None,
                captured_at_ms: now_millis(),
                native_error: None,
            });
        }

        let result = run_window_context_script(hwnd, include_image, include_accessibility_text)?;
        let image_png_base64 = result.image_png_base64.filter(|value| value.len() <= 10 * 1024 * 1024);
        Ok(EpsilonActiveWindowContext {
            active_application,
            active_window_title,
            accessible_text: result.accessible_text.map(|value| value.chars().take(8_000).collect()),
            image_png_base64,
            image_width: result.image_width,
            image_height: result.image_height,
            captured_at_ms: now_millis(),
            native_error: result.error.map(|value| value.chars().take(500).collect()),
        })
    }

    fn foreground_window() -> (isize, Option<String>, Option<String>) {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd == 0 {
            return (0, None, None);
        }
        let title_length = unsafe { GetWindowTextLengthW(hwnd) };
        let title = if title_length > 0 {
            let mut buffer = vec![0u16; title_length as usize + 1];
            let written = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
            if written > 0 {
                Some(String::from_utf16_lossy(&buffer[..written as usize]))
            } else {
                None
            }
        } else {
            None
        };

        let mut process_id = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut process_id) };
        if process_id == 0 {
            return (hwnd, None, title);
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id) };
        if handle.is_null() {
            return (hwnd, None, title);
        }
        let mut buffer = vec![0u16; 32_768];
        let mut size = buffer.len() as u32;
        let succeeded = unsafe {
            QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size)
        };
        unsafe { CloseHandle(handle) };
        let application = if succeeded != 0 && size > 0 {
            let path = String::from_utf16_lossy(&buffer[..size as usize]);
            Path::new(&path)
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
        } else {
            None
        };
        (hwnd, application, title)
    }

    fn run_window_context_script(
        hwnd: isize,
        include_image: bool,
        include_accessibility_text: bool,
    ) -> Result<PowerShellWindowContext, String> {
        use std::os::windows::process::CommandExt;
        let output = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                POWERSHELL_WINDOW_CONTEXT,
            ])
            .env("EPSILON_HWND", hwnd.to_string())
            .env("EPSILON_INCLUDE_IMAGE", if include_image { "1" } else { "0" })
            .env(
                "EPSILON_INCLUDE_ACCESSIBILITY",
                if include_accessibility_text { "1" } else { "0" },
            )
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|error| format!("Unable to start the local active-window reader: {error}"))?;
        if !output.status.success() {
            let detail = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "The local active-window reader failed: {}",
                detail.trim().chars().take(500).collect::<String>()
            ));
        }
        if output.stdout.len() > MAX_POWERSHELL_OUTPUT_BYTES {
            return Err("The active-window capture exceeded the in-memory safety limit.".to_string());
        }
        let text = String::from_utf8(output.stdout)
            .map_err(|_| "The active-window reader returned invalid UTF-8.".to_string())?;
        serde_json::from_str(text.trim())
            .map_err(|error| format!("Unable to parse the local active-window result: {error}"))
    }

    fn power_status() -> (Option<u8>, Option<bool>) {
        let mut status = SystemPowerStatus {
            ACLineStatus: 255,
            BatteryFlag: 255,
            BatteryLifePercent: 255,
            SystemStatusFlag: 0,
            BatteryLifeTime: u32::MAX,
            BatteryFullLifeTime: u32::MAX,
        };
        if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
            return (None, None);
        }
        let percentage = if status.BatteryLifePercent <= 100 {
            Some(status.BatteryLifePercent)
        } else {
            None
        };
        let charging = match status.ACLineStatus {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        };
        (percentage, charging)
    }

    fn cached_wifi_status() -> WifiSnapshot {
        let cache = WIFI_CACHE.get_or_init(|| Mutex::new(WifiCache {
            captured_at: None,
            snapshot: WifiSnapshot { connected: None, name: None },
        }));
        let mut guard = cache.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if guard.captured_at.map(|value| value.elapsed() < Duration::from_secs(20)).unwrap_or(false) {
            return guard.snapshot.clone();
        }
        guard.snapshot = read_wifi_status();
        guard.captured_at = Some(Instant::now());
        guard.snapshot.clone()
    }

    fn read_wifi_status() -> WifiSnapshot {
        use std::os::windows::process::CommandExt;
        let output = Command::new("netsh")
            .args(["wlan", "show", "interfaces"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let Ok(output) = output else {
            return WifiSnapshot { connected: None, name: None };
        };
        if !output.status.success() {
            return WifiSnapshot { connected: None, name: None };
        }
        let text = String::from_utf8_lossy(&output.stdout);
        let mut connected = false;
        let mut name = None;
        for raw_line in text.lines() {
            let line = raw_line.trim();
            let Some((key, value)) = line.split_once(':') else { continue; };
            let key = key.trim().to_ascii_lowercase();
            let value = value.trim();
            if key == "state" && value.eq_ignore_ascii_case("connected") {
                connected = true;
            }
            if key == "ssid" && !key.contains("bssid") && !value.is_empty() {
                name = Some(value.chars().take(80).collect());
            }
        }
        WifiSnapshot { connected: Some(connected), name: if connected { name } else { None } }
    }

    const POWERSHELL_WINDOW_CONTEXT: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$result = [ordered]@{
  accessibleText = $null
  imagePngBase64 = $null
  imageWidth = $null
  imageHeight = $null
  error = $null
}
try {
  $hwnd = [IntPtr]([Int64]$env:EPSILON_HWND)
  if ($env:EPSILON_INCLUDE_ACCESSIBILITY -eq '1') {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
    if ($null -ne $root) {
      $items = $root.FindAll(
        [System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.Condition]::TrueCondition
      )
      $elements = New-Object System.Collections.ArrayList
      [void]$elements.Add($root)
      $itemLimit = [Math]::Min($items.Count, 500)
      for ($itemIndex = 0; $itemIndex -lt $itemLimit; $itemIndex++) {
        [void]$elements.Add($items.Item($itemIndex))
      }
      $seen = New-Object 'System.Collections.Generic.HashSet[string]'
      $lines = New-Object 'System.Collections.Generic.List[string]'
      $total = 0
      for ($index = 0; $index -lt $elements.Count; $index++) {
        try {
          $element = [System.Windows.Automation.AutomationElement]$elements[$index]
          if ($element.Current.IsPassword) { continue }
          $name = [string]$element.Current.Name
          $values = New-Object 'System.Collections.Generic.List[string]'

          $valuePattern = $null
          if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern)) {
            $valueText = [string]([System.Windows.Automation.ValuePattern]$valuePattern).Current.Value
            if ($valueText -and $valueText.Trim()) { $values.Add($valueText.Trim()) }
          }

          $textPattern = $null
          if ($element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$textPattern)) {
            $documentText = [string]([System.Windows.Automation.TextPattern]$textPattern).DocumentRange.GetText(1800)
            if ($documentText -and $documentText.Trim()) { $values.Add($documentText.Trim()) }
          }

          $legacyPattern = $null
          if ($element.TryGetCurrentPattern([System.Windows.Automation.LegacyIAccessiblePattern]::Pattern, [ref]$legacyPattern)) {
            $legacy = [System.Windows.Automation.LegacyIAccessiblePattern]$legacyPattern
            $legacyName = [string]$legacy.Current.Name
            $legacyValue = [string]$legacy.Current.Value
            if (-not $name -and $legacyName) { $name = $legacyName }
            if ($legacyValue -and $legacyValue.Trim()) { $values.Add($legacyValue.Trim()) }
          }

          $parts = New-Object 'System.Collections.Generic.List[string]'
          if ($name -and $name.Trim()) { $parts.Add($name.Trim()) }
          foreach ($candidate in $values) {
            if ($candidate -and $candidate.Trim() -and -not $parts.Contains($candidate.Trim())) {
              $parts.Add($candidate.Trim())
            }
          }
          $piece = ($parts -join ' — ').Trim()
          if (-not $piece) { continue }
          if ($piece.Length -gt 1800) { $piece = $piece.Substring(0, 1800) }
          if ($seen.Add($piece)) {
            $lines.Add($piece)
            $total += $piece.Length + 1
            if ($total -ge 7000) { break }
          }
        } catch { }
      }
      if ($lines.Count -gt 0) { $result.accessibleText = ($lines -join "`n") }
    }
  }

  if ($env:EPSILON_INCLUDE_IMAGE -eq '1') {
    Add-Type -AssemblyName System.Drawing
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class EpsilonCaptureNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
'@
    $rect = New-Object EpsilonCaptureNative+RECT
    if ([EpsilonCaptureNative]::GetWindowRect($hwnd, [ref]$rect)) {
      $sourceWidth = [Math]::Max(1, $rect.Right - $rect.Left)
      $sourceHeight = [Math]::Max(1, $rect.Bottom - $rect.Top)
      $source = New-Object System.Drawing.Bitmap($sourceWidth, $sourceHeight)
      $graphics = [System.Drawing.Graphics]::FromImage($source)
      try {
        $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $source.Size)
      } finally {
        $graphics.Dispose()
      }
      $scale = [Math]::Min(1.0, [Math]::Min(1280.0 / $sourceWidth, 720.0 / $sourceHeight))
      $targetWidth = [Math]::Max(1, [int][Math]::Round($sourceWidth * $scale))
      $targetHeight = [Math]::Max(1, [int][Math]::Round($sourceHeight * $scale))
      $target = New-Object System.Drawing.Bitmap($targetWidth, $targetHeight)
      $targetGraphics = [System.Drawing.Graphics]::FromImage($target)
      try {
        $targetGraphics.DrawImage($source, 0, 0, $targetWidth, $targetHeight)
      } finally {
        $targetGraphics.Dispose()
        $source.Dispose()
      }
      $stream = New-Object System.IO.MemoryStream
      try {
        $target.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        $result.imagePngBase64 = [Convert]::ToBase64String($stream.ToArray())
        $result.imageWidth = $targetWidth
        $result.imageHeight = $targetHeight
      } finally {
        $stream.Dispose()
        $target.Dispose()
      }
    }
  }
} catch {
  $result.error = $_.Exception.Message
}
$result | ConvertTo-Json -Compress -Depth 4
"#;
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use super::{now_millis, EpsilonActiveWindowContext, EpsilonDesktopSnapshot};

    pub fn read_snapshot() -> Result<EpsilonDesktopSnapshot, String> {
        Ok(EpsilonDesktopSnapshot {
            active_application: None,
            active_window_title: None,
            battery_percent: None,
            charging: None,
            wifi_connected: None,
            wifi_name: None,
            captured_at_ms: now_millis(),
        })
    }

    pub fn read_active_window_context(
        _include_image: bool,
        _include_accessibility_text: bool,
        _expected_application: Option<&str>,
    ) -> Result<EpsilonActiveWindowContext, String> {
        Ok(EpsilonActiveWindowContext {
            active_application: None,
            active_window_title: None,
            accessible_text: None,
            image_png_base64: None,
            image_width: None,
            image_height: None,
            captured_at_ms: now_millis(),
            native_error: Some("Active-window understanding is currently implemented for Windows.".to_string()),
        })
    }
}
