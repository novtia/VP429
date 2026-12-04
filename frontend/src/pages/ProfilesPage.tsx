import React, { useState } from 'react';
import { api } from '../api';
import { CyberUsbStick, UsbSharedDefsSvg, UsbWireframeSilhouette } from '../components/CyberUsbStick';
import type { FullStateDto } from '../types';

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes < GB) return `${(bytes / MB).toFixed(bytes < 100 * MB ? 1 : 0)} MB`;
  return `${(bytes / GB).toFixed(bytes >= 100 * GB ? 1 : 2)} GB`;
}

function formatBytesParts(bytes: number): { num: string; unit: string } {
  if (!bytes || bytes <= 0) return { num: '0', unit: 'MB' };
  if (bytes < GB) return { num: (bytes / MB).toFixed(bytes < 100 * MB ? 1 : 0), unit: 'MB' };
  return { num: (bytes / GB).toFixed(bytes >= 100 * GB ? 1 : 2), unit: 'GB' };
}

function shortUrlHost(url: string): string {
  if (!url) return '—';
  if (url.startsWith('pool://')) return url.replace('pool://', '').toUpperCase();
  try {
    return new URL(url).hostname;
  } catch {
    return url.replace(/^https?:\/\//, '');
  }
}

const SegmentedBar: React.FC<{ pct: number; accent: string }> = ({ pct, accent }) => {
  const segs = 12;
  const lit = Math.round((pct / 100) * segs);
  return (
    <div className="flex items-center gap-[1.5px]">
      {Array.from({ length: segs }, (_, i) => {
        const on = i < lit || (pct > 0 && i === 0);
        return (
          <span
            key={i}
            className="flex-1 h-[5px] rounded-[1px]"
            style={{ background: on ? accent : 'rgba(255,255,255,0.1)' }}
          />
        );
      })}
    </div>
  );
};

const IntegratedBulkhead: React.FC<{ isAct: boolean; isExit: boolean; label: string }> = ({
  isAct,
  isExit,
  label,
}) => {
  const ledColor = isAct ? '#ff2032' : isExit ? '#25d970' : '#7a786e';
  const ledGlow = isAct
    ? '0 0 9px rgba(255, 32, 50, 0.85)'
    : isExit
      ? '0 0 8px rgba(37, 217, 112, 0.65)'
      : 'none';
  const stateTag = isAct ? 'RUN' : isExit ? 'EXIT' : label === 'EMPTY' ? 'OPEN' : 'STBY';
  const pinStyle: React.CSSProperties = isAct
    ? {
        background: '#3b090e',
        borderColor: 'rgba(255,52,70,0.85)',
        boxShadow: '0 0 5px rgba(255,30,48,0.65)',
      }
    : isExit
      ? { background: '#092b18', borderColor: 'rgba(37,217,112,0.65)' }
      : { background: '#0b0c0e', borderColor: 'rgba(255,255,255,0.16)' };

  return (
    <div className="usb-dock-bulkhead z-20 flex flex-col items-center justify-between pt-0 pb-1.5 px-2 pointer-events-none">
      <div className="w-[82px] h-[9px] -mt-[1.5px] rounded-b-[4px] bg-gradient-to-b from-[#cfd2d8] to-[#9fa3ab] border-x border-b border-[#7a7e86] shadow-[0_1px_2px_rgba(0,0,0,0.22)] flex items-center justify-center px-1">
        <div className="w-[68px] h-[6.5px] rounded-b-[2.5px] bg-[#131519] shadow-[inset_0_2px_3px_rgba(0,0,0,0.95)] flex items-center justify-evenly px-1">
          {[0, 1, 2, 3].map((k) => (
            <span key={k} className="w-[9px] h-[3px] rounded-[1px] border-b" style={pinStyle} />
          ))}
        </div>
      </div>

      <div className="w-full flex items-center justify-between gap-1.5 px-0.5">
        <span className="w-[5px] h-[5px] rounded-full bg-gradient-to-br from-[#f2f1eb] to-[#a8a599] border border-[#8e8b80] shrink-0" />
        <div className="flex-1 h-[22px] rounded-[5px] bg-[#17191d] border border-[#a8a599] shadow-[inset_0_2px_4px_rgba(0,0,0,0.90),0_1px_0_rgba(255,255,255,0.92)] flex items-center justify-between px-1.5">
          <div className="flex items-center gap-1">
            <span className={`text-[7.5px] font-mono font-bold tracking-wider ${isAct ? 'text-[#f4f5f8]' : 'text-[#9aa0ac]'}`}>
              {label}
            </span>
            <span
              className={`text-[6.5px] font-mono font-bold px-1 rounded-[2px] ${
                isAct
                  ? 'bg-[#ff2032]/25 text-[#ff6e7a]'
                  : isExit
                    ? 'bg-[#25d970]/20 text-[#5ce898]'
                    : 'bg-white/[0.08] text-[#8a909c]'
              }`}
            >
              {stateTag}
            </span>
          </div>
          <span
            className="w-[18px] h-[3.5px] rounded-full transition-all"
            style={{ background: ledColor, boxShadow: ledGlow }}
          />
        </div>
        <span className="w-[5px] h-[5px] rounded-full bg-gradient-to-br from-[#f2f1eb] to-[#a8a599] border border-[#8e8b80] shrink-0" />
      </div>
    </div>
  );
};

export const ProfilesPage: React.FC<{ data: FullStateDto; onRefresh: () => void }> = ({
  data,
  onRefresh,
}) => {
  const [drawerTab, setDrawerTab] = useState<'sub' | 'pool' | null>(null);
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [poolName, setPoolName] = useState('');
  const [poolProto, setPoolProto] = useState<'http' | 'socks5'>('http');
  const [poolUseRelay, setPoolUseRelay] = useState(true);
  const [poolLines, setPoolLines] = useState('');
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [editingQuotaId, setEditingQuotaId] = useState<string | null>(null);
  const [quotaInput, setQuotaInput] = useState('10');

  const profiles = data.config.profiles;
  const actProf = profiles.find((p) => p.id === data.config.active_profile_id) || profiles[0] || null;
  const exitProf =
    data.config.chain_exit_source?.kind === 'profile_pool'
      ? profiles.find(
          (p) =>
            data.config.chain_exit_source?.kind === 'profile_pool' &&
            data.config.chain_exit_source.profile_id === p.id
        ) || null
      : null;

  const handleAddSub = async () => {
    if (!subUrl.trim() || busy) return;
    setBusy(true);
    setDrawerError(null);
    try {
      await api.addProfile(subName.trim(), subUrl.trim());
      setSubName('');
      setSubUrl('');
      setDrawerTab(null);
      onRefresh();
    } catch (e) {
      setDrawerError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddPool = async () => {
    if (!poolLines.trim() || busy) return;
    setBusy(true);
    setDrawerError(null);
    try {
      await api.addProxyPool(poolName.trim(), poolLines, poolProto, poolUseRelay && !!data.active_node);
      setPoolName('');
      setPoolLines('');
      setDrawerTab(null);
      onRefresh();
    } catch (e) {
      setDrawerError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshProfile = async (id: string) => {
    if (syncingId) return;
    setSyncingId(id);
    try {
      await api.refreshProfile(id);
      onRefresh();
    } finally {
      setSyncingId(null);
    }
  };

  const actUsed = actProf ? actProf.local_used_bytes ?? actProf.used_bytes ?? 0 : 0;
  const actQuota = actProf ? actProf.local_quota_bytes || actProf.total_bytes || 0 : 0;
  const actPct = actQuota > 0 ? Math.min(100, (actUsed / actQuota) * 100) : 0;
  const actRemain = actQuota > 0 ? Math.max(0, actQuota - actUsed) : 0;

  return (
    <div className="relative w-full h-full flex items-stretch gap-3.5 overflow-hidden">
      <UsbSharedDefsSvg />

      {/* Scrollable Row of Milled Ceramic Slide-Bay Columns */}
      <div className="usb-rack-scroll flex-1 min-w-0 h-full overflow-x-auto overflow-y-hidden flex items-stretch gap-3 pb-0.5">
        {profiles.map((p, idx) => {
          const isAct = p.id === data.config.active_profile_id;
          const isPool = p.url.startsWith('pool://');
          const isExit =
            data.config.chain_exit_source?.kind === 'profile_pool' &&
            data.config.chain_exit_source.profile_id === p.id;
          const localUsed = p.local_used_bytes ?? p.used_bytes ?? 0;
          const quota = p.local_quota_bytes || p.total_bytes || 0;
          const pct = quota > 0 ? Math.min(100, (localUsed / quota) * 100) : 0;
          const barColor = pct >= 80 ? '#ff2938' : isAct ? '#ff2938' : '#35c470';
          const isEditing = editingQuotaId === p.id;
          const isSyncing = syncingId === p.id;
          const usedParts = formatBytesParts(localUsed);
          const bayClass = isAct ? 'is-bay-active' : isExit ? 'is-bay-exit' : '';

          return (
            <div key={p.id} className="usb-bay-col">
              {/* 1. Milled Ceramic Recessed Slide Bay */}
              <div className={`usb-slide-cavity ${bayClass} z-0`}>
                <div className="absolute top-1.5 inset-x-3 h-[16px] rounded-[4px] bg-gradient-to-b from-[#e4e6ea] to-[#c4c7ce] border border-[#9b9fa8] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_2px_rgba(0,0,0,0.16)] flex items-center justify-between px-2 pointer-events-none">
                  <span className="text-[7px] font-mono font-bold tracking-widest text-[#45484f]">
                    BAY·{String(idx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={`flex items-center gap-1 text-[7px] font-mono font-bold ${
                      isAct ? 'text-[#d91628]' : isExit ? 'text-[#177a42]' : 'text-[#6c7078]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isAct
                          ? 'bg-[#ff2032] shadow-[0_0_5px_#ff2032]'
                          : isExit
                            ? 'bg-[#22b862]'
                            : 'bg-[#8c9098]'
                      }`}
                    />
                    {isAct ? 'LOCK' : isExit ? 'EXIT' : 'STBY'}
                  </span>
                </div>
              </div>

              {/* 2. Movable 1:1 Cyber-Mechanical USB Stick with Live WebGL Shader */}
              <div
                onClick={() => api.activateProfile(p.id).then(onRefresh)}
                className={`usb-stick-unit z-10 cursor-pointer ${isAct ? 'is-active' : ''}`}
              >
                <CyberUsbStick
                  isAct={isAct}
                  isPool={isPool}
                  isExit={isExit}
                  seed={1.37 + idx * 3.45}
                />

                {/* Interactive OLED Data Overlay inside Translucent Polycarbonate Body */}
                <div
                  className="absolute flex flex-col justify-between z-10 overflow-hidden"
                  style={{ top: '46%', bottom: '12.6%', left: '20.5%', right: '19%' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* ZONE 1: Identity */}
                  <div
                    onClick={() => api.activateProfile(p.id).then(onRefresh)}
                    className="flex flex-col gap-0.5 pb-1 border-b border-white/[0.1] cursor-pointer"
                  >
                    <div className="flex items-baseline justify-between gap-0.5">
                      <span className="text-[9px] font-bold text-[#f6f5f0] truncate leading-tight tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                        {p.name}
                      </span>
                      <span
                        className={`text-[7.5px] font-mono font-bold shrink-0 tabular-nums ${
                          isAct ? 'text-[#ff6b76]' : 'text-[#5bd68a]'
                        }`}
                      >
                        {p.node_count}
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 whitespace-nowrap">
                      <span
                        className={`px-1 py-[0.5px] rounded-[2px] text-[6px] font-mono font-semibold whitespace-nowrap ${
                          isPool ? 'bg-[#35d478]/20 text-[#72f0a5]' : 'bg-white/[0.1] text-[#d0d3d0]'
                        }`}
                      >
                        {isPool ? '流量池' : '订阅'}
                      </span>
                      {isExit && (
                        <span className="px-1 py-[0.5px] rounded-[2px] bg-[#1f8a4c] text-white text-[6px] font-mono font-bold whitespace-nowrap">
                          ★落地
                        </span>
                      )}
                    </div>
                    <div className="text-[6.5px] font-mono text-[#a39496] truncate" title={p.url}>
                      {shortUrlHost(p.url)}
                    </div>
                  </div>

                  {/* ZONE 2: Hero Digital Traffic Gauge */}
                  <div className="flex-1 flex flex-col justify-center gap-1 py-0.5">
                    <div className="flex items-center justify-between text-[6.5px] font-mono">
                      <span className="text-[#a39496]">已用</span>
                      <span
                        className="font-bold tabular-nums"
                        style={{ color: quota > 0 ? barColor : '#9fa5a0' }}
                      >
                        {quota > 0 ? `${pct.toFixed(1)}%` : '∞'}
                      </span>
                    </div>

                    <div className="flex items-baseline gap-0.5 tabular-nums leading-none">
                      <span className="text-[12.5px] font-bold font-mono text-[#ffffff] tracking-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                        {usedParts.num}
                      </span>
                      <span className="text-[7px] font-mono font-semibold text-[#a89b9d]">
                        {usedParts.unit}
                      </span>
                    </div>

                    <SegmentedBar pct={pct} accent={barColor} />

                    <div className="text-[6.5px] font-mono text-[#a39496] tabular-nums truncate">
                      {quota > 0 ? `额 ${formatBytes(quota)}` : '不限额'}
                    </div>

                    <div className="flex items-center justify-between text-[7px] font-mono pt-1 pr-2.5 border-t border-white/[0.08]">
                      {isEditing ? (
                        <>
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={quotaInput}
                            onChange={(e) => setQuotaInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                api
                                  .setProfileQuota(p.id, parseFloat(quotaInput) || 0)
                                  .then(() => {
                                    setEditingQuotaId(null);
                                    onRefresh();
                                  });
                              } else if (e.key === 'Escape') {
                                setEditingQuotaId(null);
                              }
                            }}
                            autoFocus
                            className="w-[30px] h-[14px] px-0.5 rounded bg-black/85 border border-[#ff2938]/80 text-[8px] text-white outline-none tabular-nums"
                          />
                          <button
                            onClick={() =>
                              api.setProfileQuota(p.id, parseFloat(quotaInput) || 0).then(() => {
                                setEditingQuotaId(null);
                                onRefresh();
                              })
                            }
                            className="text-[#5bd68a] font-bold cursor-pointer"
                          >
                            存
                          </button>
                          <button
                            onClick={() => setEditingQuotaId(null)}
                            className="text-[#b8b0b2] cursor-pointer"
                          >
                            ✕
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => {
                              setEditingQuotaId(p.id);
                              setQuotaInput(
                                quota > 0 ? String(Math.round((quota / GB) * 100) / 100) : '100'
                              );
                            }}
                            className="text-[#c2b8ba] hover:text-white cursor-pointer transition"
                          >
                            设额度
                          </button>
                          <button
                            onClick={() => api.resetProfileTraffic(p.id).then(onRefresh)}
                            className="text-[#c2b8ba] hover:text-[#ff6b76] cursor-pointer transition"
                          >
                            清零
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* ZONE 3: Flush OLED Soft-Key Matrix */}
                  <div className="-mx-[1px] flex flex-col border-t border-white/[0.12] bg-black/40 rounded-b-[2px]">
                    <button
                      onClick={() => api.activateProfile(p.id).then(onRefresh)}
                      className={`relative w-full h-[20px] px-1 flex items-center justify-center gap-1 text-[8px] font-mono font-semibold tracking-wide cursor-pointer transition border-b border-white/[0.1] ${
                        isAct
                          ? 'bg-[#ff182b]/[0.24] text-[#ff858f]'
                          : 'bg-transparent hover:bg-white/[0.08] text-[#c8c4c5] hover:text-white'
                      }`}
                    >
                      {isAct && (
                        <span className="absolute left-0 inset-y-[3px] w-[2px] rounded-r bg-[#ff2436]" />
                      )}
                      <span
                        className={`w-1 h-1 rounded-full ${isAct ? 'bg-[#ff3646]' : 'bg-white/30'}`}
                      />
                      <span>{isAct ? '使用中' : '切换'}</span>
                    </button>

                    <div className="flex items-stretch h-[19px] divide-x divide-white/[0.1]">
                      <button
                        onClick={() => api.setChainExitPool(isExit ? null : p.id).then(onRefresh)}
                        className={`flex-1 flex items-center justify-center text-[7.5px] font-mono font-semibold cursor-pointer transition ${
                          isExit
                            ? 'bg-[#1f8a4c]/[0.28] text-[#66e398]'
                            : 'bg-transparent hover:bg-white/[0.08] text-[#b4aeb0] hover:text-white'
                        }`}
                        title="设为链式代理落地池"
                      >
                        {isExit ? '★落地' : '落地'}
                      </button>
                      {!isPool && (
                        <button
                          onClick={() => handleRefreshProfile(p.id)}
                          className="w-[18px] flex items-center justify-center bg-transparent hover:bg-white/[0.08] text-[#b4aeb0] hover:text-white cursor-pointer transition"
                          title="更新订阅节点"
                        >
                          <svg
                            width="8.5"
                            height="8.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            className={isSyncing ? 'animate-spin text-[#ff6b76]' : ''}
                          >
                            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                            <path d="M21 3v6h-6" />
                          </svg>
                        </button>
                      )}
                      {profiles.length > 1 && (
                        <button
                          onClick={() => api.deleteProfile(p.id).then(onRefresh)}
                          className="w-[17px] flex items-center justify-center bg-transparent hover:bg-[#ff182b]/[0.24] text-[#a0999b] hover:text-[#ff7580] cursor-pointer transition"
                          title="删除配置"
                        >
                          <svg
                            width="8"
                            height="8"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                          >
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Bolted Brushed-Steel + Ceramic Docking Bulkhead */}
              <IntegratedBulkhead
                isAct={isAct}
                isExit={isExit}
                label={`SLOT ${String(idx + 1).padStart(2, '0')}`}
              />
            </div>
          );
        })}

        {/* Empty Bay with 1:1 Single Continuous Outer Silhouette USB Wireframe */}
        <div
          onClick={() => {
            setDrawerError(null);
            setDrawerTab('sub');
          }}
          className="usb-bay-col cursor-pointer group"
        >
          <div className="usb-slide-cavity z-0 transition group-hover:border-[#e8222e]/65">
            <div className="absolute top-1.5 inset-x-3 h-[16px] rounded-[4px] bg-gradient-to-b from-[#e4e6ea] to-[#c4c7ce] border border-[#9b9fa8] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] flex items-center justify-between px-2 pointer-events-none">
              <span className="text-[7px] font-mono font-bold tracking-widest text-[#45484f]">
                BAY·{String(profiles.length + 1).padStart(2, '0')}
              </span>
              <span className="text-[7px] font-mono font-bold text-[#6c7078] group-hover:text-[#e8222e] transition">
                OPEN
              </span>
            </div>
          </div>

          <div
            className="usb-stick-unit z-10 pointer-events-none text-[#78756a] group-hover:text-[#d91e2c] transition-colors"
            style={{ filter: 'none' }}
          >
            <UsbWireframeSilhouette />
            <div
              className="absolute inset-x-3 flex flex-col items-center justify-center gap-2 text-center"
              style={{ top: '49%', bottom: '18%' }}
            >
              <div className="w-9 h-9 rounded-[8px] bg-[#f4f3ed]/90 border border-[#b5b2a6] group-hover:border-[#e8222e] shadow-[0_2px_5px_rgba(30,28,22,0.12),inset_0_1px_0_rgba(255,255,255,0.92)] flex items-center justify-center text-[#58564f] group-hover:text-[#e8222e] transition">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </div>
              <div className="px-1.5 py-0.5 rounded bg-[#dcdad0]/85 backdrop-blur-[1px]">
                <div className="text-[10px] font-bold text-[#3a3934] group-hover:text-[#c91626] tracking-tight transition">
                  插入新配置
                </div>
                <div className="text-[7.5px] font-mono text-[#7c796e] uppercase tracking-wider">
                  SUB / POOL
                </div>
              </div>
            </div>
          </div>

          <IntegratedBulkhead isAct={false} isExit={false} label="EMPTY" />
        </div>
      </div>

      {/* Right-Side Braun × Cyber-Mechanical Ceramic Hardware Diagnostic Instrument Panel */}
      <aside className="usb-telemetry-panel w-[204px] shrink-0 rounded-[12px] p-3 flex flex-col justify-between">
        {actProf ? (
          <>
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between pb-1.5 border-b border-[#c5c2b6]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rotate-45 bg-[#e8222e]" />
                  <span className="text-[10px] font-mono font-bold tracking-widest text-[#484640] uppercase">
                    ACTIVE BUS
                  </span>
                </div>
                <span className="flex items-center gap-1 text-[9px] font-mono font-bold text-[#d91628]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#ff2032] shadow-[0_0_5px_#ff2032]" />
                  LOCKED
                </span>
              </div>

              <div className="braun-oled-screen p-2.5 rounded-[8px] flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-[13px] font-bold text-[#f6f5f0] truncate">
                    {actProf.name}
                  </span>
                  <span className="text-[10px] font-mono font-bold text-[#ff5c6a] shrink-0">
                    {actProf.node_count} 节点
                  </span>
                </div>
                <div className="text-[9px] font-mono text-[#8e94a2] truncate" title={actProf.url}>
                  {shortUrlHost(actProf.url)}
                </div>
                <div className="flex items-center justify-between text-[8.5px] font-mono text-[#6f7584] pt-1 mt-0.5 border-t border-white/[0.08]">
                  <span>同步 {actProf.updated_at || '未同步'}</span>
                  <span className="text-[#ff6b78]">PCIe·4P</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[9px] font-mono font-bold tracking-wider text-[#626058]">
                <span>流量遥测</span>
                <span className="text-[#d91628] tabular-nums">
                  {actQuota > 0 ? `${actPct.toFixed(1)}%` : '∞'}
                </span>
              </div>
              <div className="braun-oled-screen p-2.5 rounded-[8px] flex flex-col gap-2">
                <div className="flex items-baseline justify-between tabular-nums">
                  <span className="text-[18px] font-bold font-mono text-white tracking-tight">
                    {formatBytes(actUsed)}
                  </span>
                  <span className="text-[9px] font-mono text-[#8a909e]">
                    / {actQuota > 0 ? formatBytes(actQuota) : '∞'}
                  </span>
                </div>
                <SegmentedBar pct={actPct} accent="#ff2436" />
                <div className="flex items-center justify-between text-[8.5px] font-mono text-[#858b98] pt-0.5">
                  <span>剩余可用</span>
                  <span className="text-[#dfe3ea] tabular-nums">
                    {actQuota > 0 ? formatBytes(actRemain) : '不限额'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[9px] font-mono font-bold tracking-widest text-[#626058] uppercase">
                ROUTING PATH
              </span>
              <div className="hw-readout-bay p-2.5 rounded-[8px] flex flex-col gap-1.5 text-[9.5px] font-mono">
                <div className="flex items-center justify-between">
                  <span className="text-[#6e6c64]">入口模块</span>
                  <span className="text-[#c91626] font-bold truncate max-w-[100px]">
                    {actProf.name}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 px-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#e8222e]" />
                  <span className="h-[1.5px] flex-1 bg-gradient-to-r from-[#e8222e]/60 to-[#1f8a4c]/60" />
                  <span className="text-[7.5px] font-bold text-[#78766e]">RELAY</span>
                  <span className="h-[1.5px] flex-1 bg-gradient-to-r from-[#e8222e]/60 to-[#1f8a4c]/60" />
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${exitProf ? 'bg-[#1f8a4c]' : 'bg-[#a09d92]'}`}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6e6c64]">链式落地</span>
                  <span
                    className={`font-bold truncate max-w-[100px] ${
                      exitProf ? 'text-[#177a42]' : 'text-[#8a887e]'
                    }`}
                  >
                    {exitProf ? exitProf.name : '未启用'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-[#c5c2b6]">
              {!actProf.url.startsWith('pool://') && (
                <button
                  onClick={() => handleRefreshProfile(actProf.id)}
                  disabled={syncingId === actProf.id}
                  className="hw-micro-btn w-full h-[32px] rounded-[6px] text-[#2a2926] text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  {syncingId === actProf.id ? '同步中...' : '↻ 立即更新当前订阅'}
                </button>
              )}
              <button
                onClick={() => api.resetProfileTraffic(actProf.id).then(onRefresh)}
                className="hw-micro-btn w-full h-[30px] rounded-[6px] text-[#c91626] hover:bg-[#fff2f2] text-[10px] font-mono font-bold cursor-pointer"
              >
                清零当前已用流量
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-xs font-mono text-[#78766e]">
            <span>NO MODULE INSERTED</span>
            <span className="text-[10px]">点击左侧空槽位插入订阅或流量池</span>
          </div>
        )}
      </aside>

      {/* OVERLAY DRAWER: INSERT SUBSCRIPTION / IMPORT PROXY POOL */}
      {drawerTab && (
        <div
          onClick={() => setDrawerTab(null)}
          className="absolute inset-0 z-40 bg-black/35 backdrop-blur-[2px] rounded-[12px] flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="usb-programmer-drawer w-full max-w-[580px] p-5 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between border-b border-[#d5d2c7] pb-2.5">
              <span className="text-[14px] font-bold text-[#191918]">
                {drawerTab === 'sub' ? '添加机场订阅' : '导入住宅代理流量池'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setDrawerTab('sub');
                    setDrawerError(null);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    drawerTab === 'sub'
                      ? 'bg-[#191918] text-white'
                      : 'text-[#54524c] hover:bg-black/5'
                  }`}
                >
                  机场订阅
                </button>
                <button
                  onClick={() => {
                    setDrawerTab('pool');
                    setDrawerError(null);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    drawerTab === 'pool'
                      ? 'bg-[#1f8a4c] text-white'
                      : 'text-[#54524c] hover:bg-black/5'
                  }`}
                >
                  住宅流量池
                </button>
                <button
                  onClick={() => setDrawerTab(null)}
                  className="ml-2 w-6 h-6 rounded hover:bg-black/10 text-[#54524c] font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {drawerTab === 'sub' ? (
              <div className="flex flex-col gap-3 text-xs">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-1 flex flex-col gap-1">
                    <label className="font-mono text-[10.5px] text-[#6e6c64]">配置名 (可选)</label>
                    <input
                      value={subName}
                      onChange={(e) => setSubName(e.target.value)}
                      placeholder="例如: TAG 专线"
                      className="hw-readout-bay h-[32px] px-2.5 rounded-[5px] font-mono text-[#191918] outline-none"
                    />
                  </div>
                  <div className="col-span-2 flex flex-col gap-1">
                    <label className="font-mono text-[10.5px] text-[#6e6c64]">
                      Clash / Mihomo 订阅 URL
                    </label>
                    <input
                      value={subUrl}
                      onChange={(e) => setSubUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddSub();
                      }}
                      placeholder="https://api.example.com/sub?token=..."
                      className="hw-readout-bay h-[32px] px-2.5 rounded-[5px] font-mono text-[#191918] outline-none"
                      autoFocus
                    />
                  </div>
                </div>
                {drawerError && (
                  <div className="text-[11px] font-mono text-[#e84c1e]">{drawerError}</div>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    onClick={() => setDrawerTab(null)}
                    className="hw-micro-btn h-[32px] px-3.5 rounded-[5px] font-semibold text-[#54524c] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleAddSub}
                    disabled={busy || !subUrl.trim()}
                    className="hw-btn-primary h-[32px] px-4 rounded-[5px] font-semibold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {busy ? '同步中...' : '插入并激活'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <input
                    value={poolName}
                    onChange={(e) => setPoolName(e.target.value)}
                    placeholder="流量池名称 (如 Surflare 美国家宽池)"
                    className="hw-readout-bay h-[32px] flex-1 px-2.5 rounded-[5px] font-mono text-[#191918] outline-none"
                  />
                  <select
                    value={poolProto}
                    onChange={(e) => setPoolProto(e.target.value as 'http' | 'socks5')}
                    className="hw-readout-bay h-[32px] px-2.5 rounded-[5px] font-mono text-[#191918] outline-none cursor-pointer"
                  >
                    <option value="http">HTTP</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
                <textarea
                  rows={4}
                  value={poolLines}
                  onChange={(e) => setPoolLines(e.target.value)}
                  placeholder={
                    'gate-hk.surflare.net:1000:user:pass-US-s1\ngate-hk.surflare.net:1000:user:pass-US-s2'
                  }
                  className="hw-readout-bay w-full p-2.5 rounded-[5px] font-mono text-[11px] text-[#191918] outline-none resize-none"
                />
                {drawerError && (
                  <div className="text-[11px] font-mono text-[#e84c1e]">{drawerError}</div>
                )}
                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-[#54524c] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={poolUseRelay && !!data.active_node}
                      disabled={!data.active_node}
                      onChange={(e) => setPoolUseRelay(e.target.checked)}
                      className="accent-[#e84c1e]"
                    />
                    <span>
                      通过当前节点中转
                      {data.active_node ? `：${data.active_node}` : '（需先激活前置节点）'}
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setDrawerTab(null)}
                      className="hw-micro-btn h-[32px] px-3 rounded-[5px] font-semibold text-[#54524c] cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      onClick={handleAddPool}
                      disabled={busy || !poolLines.trim()}
                      className="h-[32px] px-4 rounded-[5px] bg-[#1f8a4c] hover:bg-[#249e58] text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {busy ? '导入中...' : '导入流量池'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
