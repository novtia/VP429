use anyhow::Result;

#[cfg(windows)]
mod imp {
    use anyhow::{Context, Result};
    use windows_sys::Win32::Networking::WinInet::{
        InternetSetOptionW, INTERNET_OPTION_REFRESH, INTERNET_OPTION_SETTINGS_CHANGED,
    };
    use winreg::enums::*;
    use winreg::RegKey;

    const INTERNET_SETTINGS: &str = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    const DEFAULT_BYPASS: &str = "localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.20.*;172.21.*;172.22.*;172.23.*;172.24.*;172.25.*;172.26.*;172.27.*;172.28.*;172.29.*;172.30.*;172.31.*;192.168.*;<local>";

    fn notify_wininet() {
        unsafe {
            InternetSetOptionW(
                std::ptr::null_mut(),
                INTERNET_OPTION_SETTINGS_CHANGED,
                std::ptr::null(),
                0,
            );
            InternetSetOptionW(
                std::ptr::null_mut(),
                INTERNET_OPTION_REFRESH,
                std::ptr::null(),
                0,
            );
        }
    }

    /// Persisted marker of the exact `ProxyServer` value VP429 wrote, so that on stop / exit / next
    /// launch we only ever turn OFF a system proxy that VP429 itself owns — never another app's
    /// (e.g. Clash Verge on `127.0.0.1:7897`), and never leave our own stuck ON after a hard kill.
    fn owned_marker_path() -> std::path::PathBuf {
        crate::config::AppConfig::data_dir().join("sysproxy.owned")
    }

    fn read_owned_marker() -> Option<String> {
        std::fs::read_to_string(owned_marker_path())
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    fn same_server(a: &str, b: &str) -> bool {
        a.trim().eq_ignore_ascii_case(b.trim())
    }

    pub fn enable_system_proxy(port: u16) -> Result<()> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(INTERNET_SETTINGS)
            .context("打开 Windows Internet Settings 注册表项失败")?;

        let server = format!("127.0.0.1:{}", port);
        key.set_value("ProxyEnable", &1u32)?;
        key.set_value("ProxyServer", &server)?;
        key.set_value("ProxyOverride", &DEFAULT_BYPASS)?;
        let _ = std::fs::write(owned_marker_path(), &server);
        notify_wininet();
        Ok(())
    }

    /// Turns the Windows system proxy OFF only if it still points at the server VP429 set.
    /// If the user (or another proxy app) has since re-pointed it elsewhere, it is left untouched.
    pub fn disable_system_proxy() -> Result<()> {
        let Some(owned) = read_owned_marker() else {
            return Ok(());
        };
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu.create_subkey(INTERNET_SETTINGS)?;
        let enable: u32 = key.get_value("ProxyEnable").unwrap_or(0);
        let current: String = key.get_value("ProxyServer").unwrap_or_default();
        if enable != 0 && same_server(&current, &owned) {
            key.set_value("ProxyEnable", &0u32)?;
            notify_wininet();
        }
        let _ = std::fs::remove_file(owned_marker_path());
        Ok(())
    }

    /// On launch: if a previous VP429 session was hard-killed and left the Windows system proxy
    /// pointing at VP429's own loopback port (now dead), switch it OFF so the network works again.
    pub fn clear_stale_self_proxy(port: u16) -> bool {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok((key, _)) = hkcu.create_subkey(INTERNET_SETTINGS) else {
            return false;
        };
        let enable: u32 = key.get_value("ProxyEnable").unwrap_or(0);
        let server: String = key.get_value("ProxyServer").unwrap_or_default();
        let owned = read_owned_marker();
        let _ = std::fs::remove_file(owned_marker_path());
        let matches_owned = owned.as_deref().map(|o| same_server(&server, o)).unwrap_or(false);
        let matches_port = same_server(&server, &format!("127.0.0.1:{}", port));
        // Only treat it as stale if nothing is listening there anymore (never break a live proxy app).
        let target_port = server
            .trim()
            .rsplit_once(':')
            .and_then(|(_, p)| p.parse::<u16>().ok())
            .unwrap_or(port);
        let is_dead = std::net::TcpListener::bind(("127.0.0.1", target_port)).is_ok();
        if enable != 0 && (matches_owned || matches_port) && is_dead {
            if key.set_value("ProxyEnable", &0u32).is_ok() {
                notify_wininet();
                return true;
            }
        }
        false
    }
}

#[cfg(not(windows))]
mod imp {
    use anyhow::Result;
    pub fn enable_system_proxy(_port: u16) -> Result<()> {
        Ok(())
    }
    pub fn disable_system_proxy() -> Result<()> {
        Ok(())
    }
    pub fn clear_stale_self_proxy(_port: u16) -> bool {
        false
    }
}

pub fn enable_system_proxy(port: u16) -> Result<()> {
    imp::enable_system_proxy(port)
}

pub fn disable_system_proxy() -> Result<()> {
    imp::disable_system_proxy()
}

pub fn clear_stale_self_proxy(port: u16) -> bool {
    imp::clear_stale_self_proxy(port)
}
