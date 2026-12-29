use crate::config::AppConfig;
use crate::state::EventBus;
use crate::subscription::POOL_GROUP_NAME;
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::future::Future;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

/// Abstraction over switching the active outbound proxy node (implemented by MihomoApiClient and mock tests).
pub trait ProxySwitcher: Send + Sync {
    fn select_node<'a>(
        &'a self,
        node_name: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<()>> + Send + 'a>>;

    fn select_group_node<'a>(
        &'a self,
        _group: &'a str,
        node_name: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<()>> + Send + 'a>> {
        self.select_node(node_name)
    }
}

#[derive(Clone)]
pub struct MihomoApiClient {
    base_url: String,
    secret: String,
    client: reqwest::Client,
}

#[derive(Deserialize)]
struct DelayResp {
    delay: u64,
}

impl MihomoApiClient {
    pub fn new(api_port: u16, secret: String) -> Self {
        let client = reqwest::Client::builder()
            .no_proxy()
            .pool_max_idle_per_host(128)
            .tcp_nodelay(true)
            .timeout(Duration::from_secs(6))
            .build()
            .expect("reqwest client");
        Self {
            base_url: format!("http://127.0.0.1:{}", api_port),
            secret,
            client,
        }
    }

    pub fn api_port(&self) -> Option<u16> {
        self.base_url
            .rsplit_once(':')
            .and_then(|(_, p)| p.parse::<u16>().ok())
    }

    pub async fn health_check(&self) -> bool {
        let url = format!("{}/version", self.base_url);
        let mut req = self.client.get(&url).timeout(Duration::from_millis(800));
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        matches!(req.send().await, Ok(r) if r.status().is_success())
    }

    pub async fn select_proxy_group(&self, group: &str, node_name: &str) -> Result<()> {
        let encoded_group = urlencoding::encode(group);
        let url = format!("{}/proxies/{}", self.base_url, encoded_group);
        let body = serde_json::json!({ "name": node_name });
        let mut req = self.client.put(&url).json(&body);
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let resp = req
            .send()
            .await
            .with_context(|| format!("调用 Mihomo API 切换节点 {} 失败", node_name))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Mihomo 切换节点失败 ({}): {}", status, text));
        }
        Ok(())
    }

    pub async fn test_delay(&self, node_name: &str, timeout_ms: u64) -> Result<u64> {
        let encoded = urlencoding::encode(node_name);
        let url = format!(
            "{}/proxies/{}/delay?timeout={}&url=http://www.gstatic.com/generate_204",
            self.base_url, encoded, timeout_ms
        );
        let mut req = self
            .client
            .get(&url)
            .timeout(Duration::from_millis(timeout_ms + 800));
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("测速超时或不可用"));
        }
        let parsed: DelayResp = resp.json().await?;
        Ok(parsed.delay)
    }

    /// Native Mihomo batch group delay probe (`GET /group/{group}/delay`).
    #[allow(dead_code)]
    pub async fn test_group_delay(
        &self,
        group: &str,
        timeout_ms: u64,
    ) -> Result<HashMap<String, u64>> {
        let encoded = urlencoding::encode(group);
        let url = format!(
            "{}/group/{}/delay?timeout={}&url=http://www.gstatic.com/generate_204",
            self.base_url, encoded, timeout_ms
        );
        let mut req = self
            .client
            .get(&url)
            .timeout(Duration::from_millis(timeout_ms + 1200));
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("代理组批量测速超时或不可用"));
        }
        let map: HashMap<String, u64> = resp.json().await?;
        Ok(map)
    }

    pub async fn set_mode(&self, mode: &str) -> Result<()> {
        let url = format!("{}/configs", self.base_url);
        let body = serde_json::json!({ "mode": mode });
        let mut req = self.client.patch(&url).json(&body);
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("切换出站模式失败: HTTP {}", resp.status()));
        }
        Ok(())
    }

    pub async fn reload_config(&self, config_path: &Path) -> Result<()> {
        let url = format!("{}/configs?force=true", self.base_url);
        let body = serde_json::json!({ "path": config_path.to_string_lossy() });
        let mut req = self
            .client
            .put(&url)
            .json(&body)
            .timeout(Duration::from_secs(12));
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let resp = req
            .send()
            .await
            .context("调用 Mihomo API 热重载配置失败")?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Mihomo 热重载配置失败 ({}): {}", status, text));
        }
        Ok(())
    }

    pub async fn close_all_connections(&self) {
        let url = format!("{}/connections", self.base_url);
        let mut req = self.client.delete(&url);
        if !self.secret.is_empty() {
            req = req.bearer_auth(&self.secret);
        }
        let _ = req.send().await;
    }

    pub fn traffic_url(&self) -> String {
        format!("{}/traffic", self.base_url)
    }

    pub fn secret(&self) -> &str {
        &self.secret
    }
}

impl ProxySwitcher for MihomoApiClient {
    fn select_node<'a>(
        &'a self,
        node_name: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<()>> + Send + 'a>> {
        Box::pin(async move { self.select_proxy_group(POOL_GROUP_NAME, node_name).await })
    }

    fn select_group_node<'a>(
        &'a self,
        group: &'a str,
        node_name: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<()>> + Send + 'a>> {
        Box::pin(async move { self.select_proxy_group(group, node_name).await })
    }
}

#[cfg(windows)]
struct ProcessJob {
    handle: windows_sys::Win32::Foundation::HANDLE,
}

#[cfg(windows)]
unsafe impl Send for ProcessJob {}
#[cfg(windows)]
unsafe impl Sync for ProcessJob {}

#[cfg(windows)]
impl ProcessJob {
    fn new() -> Option<Self> {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::{
            CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };

        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                CloseHandle(handle);
                return None;
            }
            Some(Self { handle })
        }
    }

    fn assign(&self, child: &Child) {
        use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
        if let Some(raw) = child.raw_handle() {
            unsafe {
                let _ = AssignProcessToJobObject(self.handle, raw as _);
            }
        }
    }
}

#[cfg(windows)]
impl Drop for ProcessJob {
    fn drop(&mut self) {
        use windows_sys::Win32::Foundation::CloseHandle;
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

fn pid_file_path() -> PathBuf {
    AppConfig::data_dir().join("mihomo.pid")
}

fn write_pid_file(pid: u32) {
    let _ = fs::write(pid_file_path(), pid.to_string());
}

fn remove_pid_file() {
    let _ = fs::remove_file(pid_file_path());
}

fn read_pid_file() -> Option<u32> {
    fs::read_to_string(pid_file_path())
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
}

#[derive(Debug, Default)]
pub struct OrphanCleanupResult {
    pub killed: Vec<u32>,
    pub access_denied: Vec<u32>,
}

/// Terminates any lingering `mihomo.exe` orphan processes owned by VP429 (identified by PID file
/// or matching VP429's own `mihomo.exe` binary path), never touching other VPN apps like FlClash.
#[cfg(windows)]
pub fn cleanup_orphan_mihomo_processes(
    exclude_pid: Option<u32>,
    configured_bin: Option<&Path>,
) -> OrphanCleanupResult {
    use std::collections::HashSet;
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, INVALID_HANDLE_VALUE,
    };
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
    };

    const SYNCHRONIZE: u32 = 0x0010_0000;

    let normalize = |p: &Path| -> String {
        let resolved = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let s = resolved.to_string_lossy().to_ascii_lowercase();
        s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
    };

    let mut owned_paths: HashSet<String> = HashSet::new();
    owned_paths.insert(normalize(&AppConfig::bin_dir().join("mihomo.exe")));
    let local_bin = PathBuf::from("./bin/mihomo.exe");
    if local_bin.exists() {
        owned_paths.insert(normalize(&local_bin));
    }
    if let Some(cfg_bin) = configured_bin {
        owned_paths.insert(normalize(cfg_bin));
    }

    let saved_pid = read_pid_file();
    let mut candidate_pids: Vec<u32> = Vec::new();

    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap != INVALID_HANDLE_VALUE && !snap.is_null() {
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let pid = entry.th32ProcessID;
                    if Some(pid) != exclude_pid && pid > 4 {
                        let nul_pos = entry
                            .szExeFile
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(entry.szExeFile.len());
                        let exe_name = String::from_utf16_lossy(&entry.szExeFile[..nul_pos]);
                        if exe_name.eq_ignore_ascii_case("mihomo.exe") {
                            let is_saved = saved_pid == Some(pid);
                            let mut is_vp429_bin = false;
                            let mut path_known = false;
                            let qh = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                            if !qh.is_null() {
                                let mut buf = vec![0u16; 1024];
                                let mut len = buf.len() as u32;
                                if QueryFullProcessImageNameW(qh, 0, buf.as_mut_ptr(), &mut len)
                                    != 0
                                {
                                    path_known = true;
                                    let img = String::from_utf16_lossy(&buf[..len as usize]);
                                    let norm = img
                                        .to_ascii_lowercase()
                                        .strip_prefix(r"\\?\")
                                        .unwrap_or(&img.to_ascii_lowercase())
                                        .to_string();
                                    if owned_paths.contains(&norm) {
                                        is_vp429_bin = true;
                                    }
                                }
                                CloseHandle(qh);
                            }
                            // A stale PID file alone is not proof (PIDs get reused, possibly by
                            // another app's mihomo.exe); trust it only when the image path is
                            // unreadable, otherwise require VP429's own binary path.
                            if is_vp429_bin || (is_saved && !path_known) {
                                candidate_pids.push(pid);
                            }
                        }
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
        }
    }

    let mut result = OrphanCleanupResult::default();
    for pid in candidate_pids {
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, 0, pid);
            if h.is_null() {
                if GetLastError() == ERROR_ACCESS_DENIED {
                    result.access_denied.push(pid);
                }
                continue;
            }
            if TerminateProcess(h, 1) != 0 {
                let _ = WaitForSingleObject(h, 2000);
                result.killed.push(pid);
            }
            CloseHandle(h);
        }
    }

    if result.access_denied.is_empty() && exclude_pid.is_none() {
        remove_pid_file();
    }
    result
}

#[cfg(not(windows))]
pub fn cleanup_orphan_mihomo_processes(
    _exclude_pid: Option<u32>,
    _configured_bin: Option<&Path>,
) -> OrphanCleanupResult {
    OrphanCleanupResult::default()
}

pub struct MihomoManager {
    child: Mutex<Option<Child>>,
    #[cfg(windows)]
    job: Option<ProcessJob>,
    bus: Arc<EventBus>,
}

impl MihomoManager {
    pub fn new(bus: Arc<EventBus>) -> Self {
        Self {
            child: Mutex::new(None),
            #[cfg(windows)]
            job: ProcessJob::new(),
            bus,
        }
    }

    pub async fn current_pid(&self) -> Option<u32> {
        let guard = self.child.lock().await;
        guard.as_ref().and_then(|c| c.id())
    }

    pub fn resolve_binary_path(cfg: &AppConfig) -> Option<PathBuf> {
        if let Some(custom) = &cfg.mihomo_path {
            let p = PathBuf::from(custom);
            if p.exists() {
                return Some(p);
            }
        }
        let default_bin = AppConfig::bin_dir().join("mihomo.exe");
        if default_bin.exists() {
            return Some(default_bin);
        }
        let local_bin = PathBuf::from("./bin/mihomo.exe");
        if local_bin.exists() {
            return Some(local_bin);
        }
        None
    }

    pub async fn is_alive(&self) -> bool {
        let mut guard = self.child.lock().await;
        if let Some(ref mut c) = *guard {
            if let Ok(None) = c.try_wait() {
                return true;
            }
        }
        false
    }

    pub async fn start(&self, binary: &Path, runtime_yaml: &Path) -> Result<()> {
        self.stop().await;

        let mut cmd = Command::new(binary);
        cmd.arg("-d")
            .arg(AppConfig::data_dir())
            .arg("-f")
            .arg(runtime_yaml)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .with_context(|| format!("启动 mihomo 进程失败: {:?}", binary))?;

        #[cfg(windows)]
        if let Some(ref job) = self.job {
            job.assign(&child);
        }
        if let Some(pid) = child.id() {
            write_pid_file(pid);
        }

        if let Some(stdout) = child.stdout.take() {
            let bus = self.bus.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if line.contains("level=fatal") || line.contains("FTL") {
                        bus.error(format!("[mihomo] {}", line));
                    }
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let bus = self.bus.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        bus.error(format!("[mihomo] {}", line));
                    }
                }
            });
        }

        let mut guard = self.child.lock().await;
        *guard = Some(child);
        Ok(())
    }

    pub async fn stop(&self) {
        let mut guard = self.child.lock().await;
        if let Some(mut child) = guard.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
        remove_pid_file();
    }
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    assets: Vec<GithubAsset>,
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

/// Ensures `geoip.metadb` (or `country.mmdb`) and `geosite.dat` exist in `AppConfig::data_dir()`
/// by downloading from fast domestic-friendly CDN mirrors in the background.
pub async fn ensure_geodata_files(proxy_port: Option<u16>) -> bool {
    let data_dir = AppConfig::data_dir();
    let geoip_target = data_dir.join("geoip.metadb");
    let geosite_target = data_dir.join("geosite.dat");
    let has_geoip = geoip_target.exists()
        || data_dir.join("country.mmdb").exists()
        || data_dir.join("Country.mmdb").exists();
    let has_geosite = geosite_target.exists() || data_dir.join("GeoSite.dat").exists();

    if has_geoip && has_geosite {
        return false;
    }

    let build_client = |use_proxy: bool| -> Option<reqwest::Client> {
        let mut b = reqwest::Client::builder()
            .timeout(Duration::from_secs(25))
            .user_agent("VP429/0.1");
        if use_proxy {
            if let Some(p) = proxy_port {
                if let Ok(px) = reqwest::Proxy::all(format!("http://127.0.0.1:{}", p)) {
                    b = b.proxy(px);
                }
            }
        } else {
            b = b.no_proxy();
        }
        b.build().ok()
    };

    let fetch_first = |urls: &[&str], dst: &Path| {
        let urls: Vec<String> = urls.iter().map(|s| (*s).to_string()).collect();
        let dst = dst.to_path_buf();
        async move {
            for use_proxy in [false, true] {
                if use_proxy && proxy_port.is_none() {
                    continue;
                }
                let Some(client) = build_client(use_proxy) else {
                    continue;
                };
                for url in &urls {
                    if let Ok(resp) = client.get(url).send().await {
                        if resp.status().is_success() {
                            if let Ok(bytes) = resp.bytes().await {
                                if bytes.len() > 64 * 1024 {
                                    let tmp = dst.with_extension("tmp");
                                    if fs::write(&tmp, &bytes).is_ok() {
                                        let _ = fs::rename(&tmp, &dst);
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            false
        }
    };

    let mut downloaded_any = false;
    if !has_geoip {
        let ok = fetch_first(
            &[
                "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.metadb",
                "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.metadb",
                "https://gcore.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.metadb",
            ],
            &geoip_target,
        )
        .await;
        if ok {
            downloaded_any = true;
        }
    }
    if !has_geosite {
        let ok = fetch_first(
            &[
                "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
                "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
                "https://gcore.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
            ],
            &geosite_target,
        )
        .await;
        if ok {
            downloaded_any = true;
        }
    }
    downloaded_any
}

pub async fn download_mihomo_core(bus: &EventBus) -> Result<PathBuf> {
    bus.info("正在从 GitHub 获取最新 Mihomo Release 信息...");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .user_agent("vertex-vpn/0.1")
        .build()?;

    let release: GithubRelease = client
        .get("https://api.github.com/repos/MetaCubeX/mihomo/releases/latest")
        .send()
        .await
        .context("请求 GitHub Releases API 失败")?
        .error_for_status()?
        .json()
        .await?;

    let asset = release
        .assets
        .iter()
        .find(|a| {
            a.name.starts_with("mihomo-windows-amd64-v")
                && a.name.ends_with(".zip")
                && !a.name.contains("compatible")
                && !a.name.contains("go1")
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.starts_with("mihomo-windows-amd64") && a.name.ends_with(".zip"))
        })
        .ok_or_else(|| anyhow!("未在 Release {} 中找到 Windows amd64 压缩包", release.tag_name))?;

    bus.info(format!("正在下载 {} ({})...", asset.name, release.tag_name));
    let bytes = client
        .get(&asset.browser_download_url)
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;

    let bin_dir = AppConfig::bin_dir();
    let target_exe = bin_dir.join("mihomo.exe");

    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut extracted = false;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i)?;
        if file.name().ends_with(".exe") {
            let mut out = fs::File::create(&target_exe)?;
            std::io::copy(&mut file, &mut out)?;
            extracted = true;
            break;
        }
    }
    if !extracted {
        return Err(anyhow!("压缩包中未找到 mihomo.exe"));
    }

    bus.ok(format!("Mihomo 内核已安装至 {:?}", target_exe));
    Ok(target_exe)
}

#[cfg(windows)]
pub fn is_elevated() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            &mut elevation as *mut _ as *mut _,
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        );
        CloseHandle(token);
        ok != 0 && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    false
}

#[cfg(windows)]
pub fn relaunch_as_admin() -> Result<()> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let exe = std::env::current_exe().context("获取当前可执行文件路径失败")?;
    let verb: Vec<u16> = OsStr::new("runas").encode_wide().chain(Some(0)).collect();
    let file: Vec<u16> = exe.as_os_str().encode_wide().chain(Some(0)).collect();
    let res = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res as isize) <= 32 {
        return Err(anyhow!("请求管理员权限失败或用户取消了 UAC 授权"));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn relaunch_as_admin() -> Result<()> {
    Err(anyhow!("当前平台不支持自动提权"))
}

/// Non-blocking background check for other active VPN TUN virtual adapters (never blocks start or ping).
#[cfg(windows)]
pub async fn detect_other_vpn_tun_async() -> Option<String> {
    tokio::task::spawn_blocking(|| {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let out = std::process::Command::new("ipconfig")
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let vpn_tun_keywords = ["flclash", "meta tunnel", "clash", "sing-box"];
        // `ipconfig` prints one block per adapter: an unindented header line followed by
        // indented detail lines (incl. `Description ... : Meta Tunnel`). Evaluate per block so
        // VP429's own adapter (`VP429-TUN`, also described as "Meta Tunnel") is skipped entirely.
        let mut blocks: Vec<String> = Vec::new();
        for line in text.lines() {
            if line.trim().is_empty() {
                continue;
            }
            let is_header = !line.starts_with(' ') && !line.starts_with('\t');
            if is_header || blocks.is_empty() {
                blocks.push(String::new());
            }
            if let Some(b) = blocks.last_mut() {
                b.push_str(&line.to_ascii_lowercase());
                b.push('\n');
            }
        }
        for block in blocks {
            if block.contains("vp429") {
                continue;
            }
            if let Some(kw) = vpn_tun_keywords.iter().find(|&&kw| block.contains(kw)) {
                return Some((*kw).to_string());
            }
        }
        None
    })
    .await
    .ok()
    .flatten()
}

#[cfg(not(windows))]
pub async fn detect_other_vpn_tun_async() -> Option<String> {
    None
}
