import { Bot, Zap, Radio, Brain, FolderOpen, BookOpen, MessageSquare, Code2 } from 'lucide-react'

const gradients = [
  { name: 'Orange Primary', class: 'gradient-primary', description: '活力橙色 - 主色调' },
  { name: 'Blue', class: 'gradient-blue', description: '商务蓝色 - 专业信任' },
  { name: 'Purple', class: 'gradient-purple', description: '创意紫色 - 智慧想象' },
  { name: 'Green', class: 'gradient-green', description: '成功绿色 - 增长通过' },
  { name: 'Pink', class: 'gradient-pink', description: '活力粉色 - 热情活跃' },
  { name: 'Cyan', class: 'gradient-cyan', description: '科技青色 - 创新前沿' },
  { name: 'Red', class: 'gradient-red', description: '热情红色 - 能量紧迫' },
  { name: 'Indigo', class: 'gradient-indigo', description: '深邃靛蓝 - 稳重视野' },
  { name: 'Sunset', class: 'gradient-sunset', description: '晚霞渐变 - 温暖层次' },
  { name: 'Ocean', class: 'gradient-ocean', description: '深海渐变 - 冷静深度' },
  { name: 'Aurora', class: 'gradient-aurora', description: '极光渐变 - 自然梦幻' },
  { name: 'Warm', class: 'gradient-warm', description: '暖色渐变 - 温馨舒适' },
  { name: 'Cool', class: 'gradient-cool', description: '冷色渐变 - 清新爽朗' },
]

const textGradients = [
  { name: 'Orange Text', class: 'text-gradient', sample: '橙色文字' },
  { name: 'Blue Text', class: 'text-gradient-blue', sample: '蓝色文字' },
  { name: 'Purple Text', class: 'text-gradient-purple', sample: '紫色文字' },
  { name: 'Green Text', class: 'text-gradient-green', sample: '绿色文字' },
  { name: 'Pink Text', class: 'text-gradient-pink', sample: '粉色文字' },
  { name: 'Cyan Text', class: 'text-gradient-cyan', sample: '青色文字' },
  { name: 'Rainbow Text', class: 'text-gradient-rainbow', sample: '彩虹动效' },
]

const iconGradients = [
  { name: 'Orange', class: 'icon-gradient-orange', icon: Bot },
  { name: 'Blue', class: 'icon-gradient-blue', icon: Zap },
  { name: 'Purple', class: 'icon-gradient-purple', icon: Brain },
  { name: 'Green', class: 'icon-gradient-green', icon: Radio },
  { name: 'Pink', class: 'icon-gradient-pink', icon: Heart },
  { name: 'Cyan', class: 'icon-gradient-cyan', icon: Code2 },
  { name: 'Sunset', class: 'icon-gradient-sunset', icon: MessageSquare },
  { name: 'Ocean', class: 'icon-gradient-ocean', icon: FolderOpen },
  { name: 'Aurora', class: 'icon-gradient-aurora', icon: BookOpen },
]

function Heart({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  )
}

export default function DesignSystem() {
  return (
    <div className="space-y-10">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-text-primary">设计系统</h1>
        <p className="mt-1 text-sm text-text-tertiary">ONECLAW 渐变色 UI 组件库</p>
      </div>

      {/* 渐变背景 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">渐变背景 (Gradient Backgrounds)</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {gradients.map(g => (
            <div key={g.name} className="space-y-2">
              <div className={`h-20 rounded-xl ${g.class} shadow-md`}></div>
              <div className="text-sm font-medium text-text-primary">{g.name}</div>
              <div className="text-xs text-text-tertiary">{g.description}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 文字渐变 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">文字渐变 (Text Gradients)</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
          {textGradients.map(g => (
            <div key={g.name} className={`text-2xl font-bold ${g.class}`}>
              {g.sample}
            </div>
          ))}
        </div>
      </section>

      {/* 图标渐变 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">图标渐变 (Icon Gradients)</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-9 gap-4">
          {iconGradients.map(item => {
            const Icon = item.icon
            return (
              <div key={item.name} className="space-y-2">
                <div className={`flex h-14 w-14 items-center justify-center rounded-2xl ${item.class} shadow-md mx-auto`}>
                  <Icon size={24} className="text-white" />
                </div>
                <div className="text-xs font-medium text-text-primary text-center">{item.name}</div>
              </div>
            )
          })}
        </div>
      </section>

      {/* 徽章渐变 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">徽章 (Badges)</h2>
        <div className="flex flex-wrap gap-3">
          <span className="badge-gradient badge-gradient-orange">橙色徽章</span>
          <span className="badge-gradient badge-gradient-blue">蓝色徽章</span>
          <span className="badge-gradient badge-gradient-purple">紫色徽章</span>
          <span className="badge-gradient badge-gradient-green">绿色徽章</span>
          <span className="badge-gradient badge-gradient-pink">粉色徽章</span>
        </div>
      </section>

      {/* 卡片渐变 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">渐变卡片 (Gradient Cards)</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="card-gradient card-gradient-orange p-6 rounded-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">橙色卡片</h3>
            <p className="text-sm text-text-secondary">带有橙色渐变背景的卡片组件，适合高亮重要内容。</p>
          </div>
          <div className="card-gradient card-gradient-blue p-6 rounded-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">蓝色卡片</h3>
            <p className="text-sm text-text-secondary">带有蓝色渐变背景的卡片组件，适合展示专业内容。</p>
          </div>
          <div className="card-gradient card-gradient-purple p-6 rounded-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">紫色卡片</h3>
            <p className="text-sm text-text-secondary">带有紫色渐变背景的卡片组件，适合展示创意内容。</p>
          </div>
          <div className="card-gradient card-gradient-green p-6 rounded-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">绿色卡片</h3>
            <p className="text-sm text-text-secondary">带有绿色渐变背景的卡片组件，适合展示成功状态。</p>
          </div>
          <div className="card-gradient card-gradient-pink p-6 rounded-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">粉色卡片</h3>
            <p className="text-sm text-text-secondary">带有粉色渐变背景的卡片组件，适合展示活力内容。</p>
          </div>
        </div>
      </section>

      {/* 动态边框 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">动态渐变边框 (Animated Border)</h2>
        <div className="flex gap-6">
          <div className="border-gradient border-gradient-animated p-8 rounded-2xl w-64">
            <h3 className="text-base font-semibold text-text-primary mb-2">旋转边框</h3>
            <p className="text-sm text-text-secondary">这个卡片有动态旋转的渐变边框效果。</p>
          </div>
          <div className="border-gradient border-gradient-blue p-8 rounded-2xl w-64">
            <h3 className="text-base font-semibold text-text-primary mb-2">蓝色边框</h3>
            <p className="text-sm text-text-secondary">静态蓝色渐变边框效果。</p>
          </div>
          <div className="border-gradient border-gradient-purple p-8 rounded-2xl w-64">
            <h3 className="text-base font-semibold text-text-primary mb-2">紫色边框</h3>
            <p className="text-sm text-text-secondary">静态紫色渐变边框效果。</p>
          </div>
        </div>
      </section>

      {/* 按钮示例 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">按钮样式 (Button Styles)</h2>
        <div className="flex flex-wrap gap-3">
          <button className="gradient-primary px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            橙色按钮
          </button>
          <button className="gradient-blue px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            蓝色按钮
          </button>
          <button className="gradient-purple px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            紫色按钮
          </button>
          <button className="gradient-green px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            绿色按钮
          </button>
          <button className="gradient-pink px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            粉色按钮
          </button>
          <button className="gradient-sunset px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            晚霞按钮
          </button>
          <button className="gradient-ocean px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            海洋按钮
          </button>
          <button className="gradient-aurora px-5 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all">
            极光按钮
          </button>
        </div>
      </section>

      {/* Stat 卡片示例 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">统计卡片 (Stat Cards)</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-bg-secondary p-5 border border-border-subtle shadow-sm">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-primary">
                <Bot size={20} className="text-white" />
              </div>
            </div>
            <div className="mt-4 text-3xl font-bold text-text-primary">12</div>
            <div className="mt-1 text-sm text-text-tertiary">Agents</div>
          </div>
          <div className="rounded-2xl bg-bg-secondary p-5 border border-border-subtle shadow-sm">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-blue">
                <MessageSquare size={20} className="text-white" />
              </div>
            </div>
            <div className="mt-4 text-3xl font-bold text-text-primary">284</div>
            <div className="mt-1 text-sm text-text-tertiary">会话数</div>
          </div>
          <div className="rounded-2xl bg-bg-secondary p-5 border border-border-subtle shadow-sm">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-purple">
                <Zap size={20} className="text-white" />
              </div>
            </div>
            <div className="mt-4 text-3xl font-bold text-text-primary">56</div>
            <div className="mt-1 text-sm text-text-tertiary">技能数</div>
          </div>
          <div className="rounded-2xl bg-bg-secondary p-5 border border-border-subtle shadow-sm">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-green">
                <Brain size={20} className="text-white" />
              </div>
            </div>
            <div className="mt-4 text-3xl font-bold text-text-primary">8</div>
            <div className="mt-1 text-sm text-text-tertiary">模型数</div>
          </div>
        </div>
      </section>

      {/* 使用指南 */}
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-4">使用指南</h2>
        <div className="rounded-2xl bg-bg-secondary p-6 border border-border-subtle shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">渐变背景</h3>
            <code className="text-xs text-text-secondary bg-bg-tertiary px-3 py-2 rounded-lg block">
              &lt;div className="gradient-primary"&gt;...&lt;/div&gt;
            </code>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">文字渐变</h3>
            <code className="text-xs text-text-secondary bg-bg-tertiary px-3 py-2 rounded-lg block">
              &lt;h1 className="text-gradient"&gt;标题&lt;/h1&gt;
            </code>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">图标渐变</h3>
            <code className="text-xs text-text-secondary bg-bg-tertiary px-3 py-2 rounded-lg block">
              &lt;div className="icon-gradient-blue"&gt;&lt;Icon /&gt;&lt;/div&gt;
            </code>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-primary mb-2">徽章</h3>
            <code className="text-xs text-text-secondary bg-bg-tertiary px-3 py-2 rounded-lg block">
              &lt;span className="badge-gradient badge-gradient-purple"&gt;新&lt;/span&gt;
            </code>
          </div>
        </div>
      </section>
    </div>
  )
}
