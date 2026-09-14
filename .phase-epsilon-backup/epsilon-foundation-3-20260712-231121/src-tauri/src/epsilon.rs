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

#[tauri::command]
pub fn epsilon_get_desktop_snapshot() -> Result<EpsilonDesktopSnapshot, String> {
    platform::read_snapshot()
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{now_millis, EpsilonDesktopSnapshot};
    use std::{
        ffi::c_void,
        path::Path,
        process::Command,
        sync::{Mutex, OnceLock},
        time::{Duration, Instant},
    };

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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

    static WIFI_CACHE: OnceLock<Mutex<WifiCache>> = OnceLock::new();

    pub fn read_snapshot() -> Result<EpsilonDesktopSnapshot, String> {
        let (active_application, active_window_title) = foreground_window();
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

    fn foreground_window() -> (Option<String>, Option<String>) {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd == 0 {
            return (None, None);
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
            return (None, title);
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id) };
        if handle.is_null() {
            return (None, title);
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
        (application, title)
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
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use super::{now_millis, EpsilonDesktopSnapshot};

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
}
