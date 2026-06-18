import { useState, useEffect } from "react";
import {
  Loader2,
  RefreshCw,
  Monitor,
  Smartphone,
  Server,
  Wifi,
  WifiOff,
  Trash2,
  Check,
  X,
  AlertCircle,
  CheckCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { fetchJSON } from "../lib/api";
import ConfirmModal from "../components/ConfirmModal";

interface NodeInfo {
  nodeId: string;
  displayName?: string;
  platform?: string;
  version?: string;
  coreVersion?: string;
  uiVersion?: string;
  remoteIp?: string;
  deviceFamily?: string;
  modelIdentifier?: string;
  caps?: string[];
  commands?: string[];
  permissions?: Record<string, boolean>;
  paired?: boolean;
  connected?: boolean;
  connectedAtMs?: number;
}

interface PairedNode {
  nodeId: string;
  displayName?: string;
  platform?: string;
  version?: string;
  remoteIp?: string;
  permissions?: Record<string, boolean>;
  createdAtMs?: number;
  approvedAtMs?: number;
  lastConnectedAtMs?: number;
}

interface PendingRequest {
  requestId: string;
  nodeId: string;
  displayName?: string;
  platform?: string;
  version?: string;
  remoteIp?: string;
  ts: number;
}

interface NodesResponse {
  nodes: NodeInfo[];
  pending: PendingRequest[];
  paired: PairedNode[];
}

function getPlatformIcon(platform?: string) {
  const p = (platform || "").toLowerCase();
  if (
    p.includes("ios") ||
    p.includes("android") ||
    p.includes("iphone") ||
    p.includes("ipad")
  )
    return <Smartphone size={16} />;
  if (p.includes("darwin") || p.includes("macos") || p.includes("mac"))
    return <Monitor size={16} />;
  return <Server size={16} />;
}

function getPlatformLabel(platform?: string, deviceFamily?: string) {
  const p = (platform || deviceFamily || "").toLowerCase();
  if (p.includes("darwin") || p.includes("macos")) return "macOS";
  if (p.includes("ios")) return "iOS";
  if (p.includes("android")) return "Android";
  if (p.includes("linux")) return "Linux";
  if (p.includes("win")) return "Windows";
  return platform || "Unknown";
}

function timeAgo(ms?: number) {
  if (!ms) return "-";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "刚刚";
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  return `${Math.floor(diff / 86400_000)} 天前`;
}

export default function Nodes() {
  const [data, setData] = useState<NodesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [expandedNode, setExpandedNode] = useState<string | null>(null);
  const [nodeDetails, setNodeDetails] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ nodeId: string; name?: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchJSON<NodesResponse>("/api/openclaw/nodes");
      setData(result);
    } catch (err: any) {
      setError(err?.message || "加载失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const flash = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3000);
  };

  const handleApprove = async (requestId: string) => {
    try {
      await fetchJSON("/api/openclaw/nodes/pair/approve", {
        method: "POST",
        body: JSON.stringify({ requestId }),
      });
      flash("已批准配对请求");
      loadData();
    } catch (err: any) {
      setError(err?.message || "操作失败");
    }
  };

  const handleReject = async (requestId: string) => {
    try {
      await fetchJSON("/api/openclaw/nodes/pair/reject", {
        method: "POST",
        body: JSON.stringify({ requestId }),
      });
      flash("已拒绝配对请求");
      loadData();
    } catch (err: any) {
      setError(err?.message || "操作失败");
    }
  };

  const handleDelete = (nodeId: string, name?: string) => {
    setDeleteTarget({ nodeId, name })
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    const { nodeId, name } = deleteTarget;
    try {
      await fetchJSON(`/api/openclaw/nodes/${encodeURIComponent(nodeId)}`, {
        method: "DELETE",
      });
      flash("节点已移除");
      loadData();
    } catch (err: any) {
      setError(err?.message || "删除失败");
    } finally {
      setDeleteTarget(null);
    }
  };

  const toggleDetail = async (nodeId: string) => {
    if (expandedNode === nodeId) {
      setExpandedNode(null);
      setNodeDetails(null);
      return;
    }
    setExpandedNode(nodeId);
    setLoadingDetail(true);
    try {
      const detail = await fetchJSON<Record<string, unknown>>(
        `/api/openclaw/nodes/${encodeURIComponent(nodeId)}`
      );
      setNodeDetails(detail);
    } catch {
      setNodeDetails(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  // Merge node.list nodes with paired list to get a complete view
  const mergedNodes: (NodeInfo & { lastConnectedAtMs?: number })[] = [];
  if (data) {
    const seenIds = new Set<string>();
    // Connected/live nodes first
    for (const n of data.nodes) {
      seenIds.add(n.nodeId);
      const pairedInfo = data.paired.find((p) => p.nodeId === n.nodeId);
      mergedNodes.push({
        ...n,
        lastConnectedAtMs: pairedInfo?.lastConnectedAtMs,
      });
    }
    // Paired but not currently connected
    for (const p of data.paired) {
      if (!seenIds.has(p.nodeId)) {
        mergedNodes.push({
          nodeId: p.nodeId,
          displayName: p.displayName,
          platform: p.platform,
          version: p.version,
          remoteIp: p.remoteIp,
          permissions: p.permissions,
          paired: true,
          connected: false,
          lastConnectedAtMs: p.lastConnectedAtMs,
        });
      }
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">Node 管理</h1>
          <p className="mt-1 text-sm text-text-tertiary">
            管理连接到网关的 Node 设备
          </p>
        </div>
        <button
          onClick={loadData}
          className="flex items-center gap-2 rounded-xl bg-bg-secondary border border-border-subtle px-4 py-2 text-sm text-text-secondary hover:text-primary transition-colors"
        >
          <RefreshCw size={16} />
          刷新
        </button>
      </div>

      {/* Messages */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button
            onClick={() => setError("")}
            className="text-error hover:text-error/80"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <CheckCircle size={16} />
          {successMsg}
        </div>
      )}

      <div className="space-y-6">
        {/* Pending Pairing Requests */}
        {data && data.pending.length > 0 && (
          <section className="block-3d rounded-2xl border border-warning/20 bg-warning-bg overflow-hidden">
            <div className="px-5 py-3 border-b border-warning/20 flex items-center gap-2">
              <AlertCircle size={16} className="text-warning" />
              <h2 className="text-sm font-semibold text-text-primary">
                待批准的配对请求
              </h2>
              <span className="rounded-full bg-warning px-2 py-0.5 text-xs text-white font-medium">
                {data.pending.length}
              </span>
            </div>
            <div className="divide-y divide-border-subtle">
              {data.pending.map((req) => (
                <div
                  key={req.requestId}
                  className="px-5 py-3 flex items-center gap-4"
                >
                  <div className="text-text-tertiary">
                    {getPlatformIcon(req.platform)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-text-primary">
                      {req.displayName || req.nodeId.slice(0, 12)}
                    </div>
                    <div className="text-xs text-text-tertiary flex gap-3 mt-0.5">
                      <span>{getPlatformLabel(req.platform)}</span>
                      {req.remoteIp && <span>{req.remoteIp}</span>}
                      {req.version && <span>v{req.version}</span>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleApprove(req.requestId)}
                      className="flex items-center gap-1 rounded-xl gradient-green px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
                    >
                      <Check size={14} />
                      批准
                    </button>
                    <button
                      onClick={() => handleReject(req.requestId)}
                      className="flex items-center gap-1 rounded-xl gradient-red px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
                    >
                      <X size={14} />
                      拒绝
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Node List */}
        <section className="block-3d rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden">
          <div className="px-5 py-3 border-b border-border-subtle flex items-center gap-2">
            <Monitor size={16} className="text-text-tertiary" />
            <h2 className="text-sm font-semibold text-text-primary">
              已配对节点
            </h2>
            <span className="rounded-full bg-bg-tertiary px-2 py-0.5 text-xs text-text-tertiary font-medium">
              {mergedNodes.length}
            </span>
          </div>

          {mergedNodes.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-bg-tertiary mx-auto mb-4">
                <Server size={24} className="text-text-tertiary" />
              </div>
              <p className="text-sm text-text-tertiary">暂无已配对的节点</p>
              <p className="text-xs text-text-tertiary mt-1">
                在其他设备上运行{" "}
                <code className="bg-bg-tertiary px-1.5 py-0.5 rounded text-primary font-mono">
                  openclaw node run --host &lt;gateway-host&gt;
                </code>{" "}
                来添加节点
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {mergedNodes.map((node) => (
                <div key={node.nodeId}>
                  <div
                    className="px-5 py-3 flex items-center gap-4 hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={() => toggleDetail(node.nodeId)}
                  >
                    <div className="text-text-tertiary">
                      {getPlatformIcon(node.platform || node.deviceFamily)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-text-primary">
                          {node.displayName || node.nodeId.slice(0, 12)}
                        </span>
                        <span className="flex items-center gap-1">
                          {node.connected ? (
                            <>
                              <Wifi size={12} className="text-success" />
                              <span className="text-xs text-success">在线</span>
                            </>
                          ) : (
                            <>
                              <WifiOff
                                size={12}
                                className="text-text-tertiary/50"
                              />
                              <span className="text-xs text-text-tertiary/50">
                                离线
                              </span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="text-xs text-text-tertiary flex gap-3 mt-0.5">
                        <span>
                          {getPlatformLabel(node.platform, node.deviceFamily)}
                        </span>
                        {node.remoteIp && <span>{node.remoteIp}</span>}
                        {node.version && <span>v{node.version}</span>}
                        {node.lastConnectedAtMs && !node.connected && (
                          <span>
                            最后连接：{timeAgo(node.lastConnectedAtMs)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(node.nodeId, node.displayName);
                        }}
                        className="rounded-xl p-2 text-text-tertiary hover:text-error hover:bg-error-bg transition-colors"
                        title="移除节点"
                      >
                        <Trash2 size={14} />
                      </button>
                      {expandedNode === node.nodeId ? (
                        <ChevronUp size={14} className="text-text-tertiary" />
                      ) : (
                        <ChevronDown size={14} className="text-text-tertiary" />
                      )}
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {expandedNode === node.nodeId && (
                    <div className="px-5 pb-4 bg-bg-tertiary">
                      {loadingDetail ? (
                        <div className="py-4 flex justify-center">
                          <Loader2
                            size={16}
                            className="animate-spin text-primary"
                          />
                        </div>
                      ) : (
                        <div className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-xs pt-2">
                          <span className="text-text-tertiary">Node ID</span>
                          <span className="text-text-primary font-mono break-all">
                            {node.nodeId}
                          </span>

                          {node.modelIdentifier && (
                            <>
                              <span className="text-text-tertiary">
                                设备型号
                              </span>
                              <span className="text-text-primary">
                                {node.modelIdentifier}
                              </span>
                            </>
                          )}

                          {node.coreVersion && (
                            <>
                              <span className="text-text-tertiary">
                                Core 版本
                              </span>
                              <span className="text-text-primary">
                                {node.coreVersion}
                              </span>
                            </>
                          )}

                          {node.uiVersion && (
                            <>
                              <span className="text-text-tertiary">
                                UI 版本
                              </span>
                              <span className="text-text-primary">
                                {node.uiVersion}
                              </span>
                            </>
                          )}

                          {node.caps && node.caps.length > 0 && (
                            <>
                              <span className="text-text-tertiary">功能</span>
                              <div className="flex flex-wrap gap-1">
                                {node.caps.map((cap) => (
                                  <span
                                    key={cap}
                                    className="rounded bg-bg-secondary px-1.5 py-0.5 text-text-secondary border border-border-subtle"
                                  >
                                    {cap}
                                  </span>
                                ))}
                              </div>
                            </>
                          )}

                          {node.commands && node.commands.length > 0 && (
                            <>
                              <span className="text-text-tertiary">命令</span>
                              <div className="flex flex-wrap gap-1">
                                {node.commands.map((cmd) => (
                                  <span
                                    key={cmd}
                                    className="rounded bg-primary/10 px-1.5 py-0.5 text-primary"
                                  >
                                    {cmd}
                                  </span>
                                ))}
                              </div>
                            </>
                          )}

                          {node.permissions &&
                            Object.keys(node.permissions).length > 0 && (
                              <>
                                <span className="text-text-tertiary">权限</span>
                                <div className="flex flex-wrap gap-1">
                                  {Object.entries(node.permissions).map(
                                    ([key, granted]) => (
                                      <span
                                        key={key}
                                        className={`rounded px-1.5 py-0.5 ${
                                          granted
                                            ? "bg-success/10 text-success"
                                            : "bg-error/10 text-error"
                                        }`}
                                      >
                                        {key}={granted ? "yes" : "no"}
                                      </span>
                                    )
                                  )}
                                </div>
                              </>
                            )}

                          {nodeDetails && (
                            <>
                              <span className="text-text-tertiary">
                                原始数据
                              </span>
                              <pre className="rounded bg-bg-secondary border border-border-subtle p-2 overflow-x-auto text-text-secondary max-h-40">
                                {JSON.stringify(nodeDetails, null, 2)}
                              </pre>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* How to add nodes */}
        <section className="block-3d rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden">
          <div className="px-5 py-3 border-b border-border-subtle">
            <h2 className="text-sm font-semibold text-text-primary">
              如何添加节点
            </h2>
          </div>
          <div className="px-5 py-4 space-y-3 text-sm text-text-secondary">
            <div>
              <p className="font-medium text-text-primary mb-1">远程主机</p>
              <code className="block bg-bg-tertiary rounded-xl px-3 py-2 text-xs text-primary font-mono">
                openclaw node run --host &lt;gateway-host&gt; --port 18789
                --display-name "My Node"
              </code>
            </div>
            <div>
              <p className="font-medium text-text-primary mb-1">
                macOS 菜单栏应用
              </p>
              <p className="text-xs">
                在 OpenClaw 菜单栏应用中启用 Node 模式，应用会自动连接到网关
              </p>
            </div>
            <div>
              <p className="font-medium text-text-primary mb-1">
                通过 SSH 隧道
              </p>
              <code className="block bg-bg-tertiary rounded-xl px-3 py-2 text-xs text-primary font-mono whitespace-pre-wrap">
                {`ssh -N -L 18790:127.0.0.1:18789 user@gateway-host
openclaw node run --host 127.0.0.1 --port 18790`}
              </code>
            </div>
            <p className="text-xs text-text-tertiary">
              新节点连接后会出现在"待批准的配对请求"中，批准后即可使用
            </p>
          </div>
        </section>
      </div>

      <ConfirmModal
        open={deleteTarget !== null}
        title="确认删除"
        message={`确定要移除节点 "${deleteTarget?.name || deleteTarget?.nodeId}" 吗？`}
        variant="danger"
        onConfirm={doDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
