import { useRef, useCallback, useEffect, useState } from 'react'
import { PAGInit } from 'libpag'

export interface UsePAGPlayerOptions {
  /**
   * 是否循环播放
   */
  loop?: boolean
  /**
   * 播放完成回调
   */
  onComplete?: () => void
  /**
   * 播放错误回调
   */
  onError?: (error: Error) => void
}

export interface UsePAGPlayerReturn {
  /**
   * 播放 PAG 动画
   * @param pagPath PAG 文件路径
   * @param container 容器元素或容器 ID（可选，默认创建 canvas）
   */
  play: (pagPath: string, container?: HTMLElement | string) => Promise<void>
  /**
   * 停止播放
   */
  stop: () => void
  /**
   * 暂停播放
   */
  pause: () => void
  /**
   * 恢复播放
   */
  resume: () => void
  /**
   * 是否正在播放
   */
  isPlaying: boolean
  /**
   * 当前播放的 PAG 视图
   */
  currentPAGView: any | null
}

/**
 * PAG 动画播放 Hook
 * 用于播放 PAG 格式的动画文件
 */
export function usePAGPlayer(options: UsePAGPlayerOptions = {}): UsePAGPlayerReturn {
  const { loop = false, onComplete, onError } = options
  
  const pagViewRef = useRef<any | null>(null)
  const pagFileRef = useRef<any | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const containerRef = useRef<HTMLElement | null>(null)
  const isPlayingRef = useRef(false)
  const isInitializedRef = useRef(false)
  const [isPlaying, setIsPlaying] = useState(false)

  // 初始化 PAG 的 Promise 和 PAG 对象引用
  const initPromiseRef = useRef<Promise<any> | null>(null)
  const pagInstanceRef = useRef<any | null>(null)

  // 确保 PAG 初始化的函数
  const ensurePAGInitialized = useCallback(async () => {
    // 如果已经初始化，直接返回 PAG 实例
    if (isInitializedRef.current && pagInstanceRef.current) {
      return pagInstanceRef.current
    }

    // 如果已经有初始化进行中，等待它完成
    if (initPromiseRef.current) {
      const PAG = await initPromiseRef.current
      return PAG
    }

    // 开始新的初始化
    initPromiseRef.current = (async () => {
      try {
        // PAGInit 直接返回 PAG 对象
        const PAG = await PAGInit()
        
        if (!PAG) {
          throw new Error('PAG 初始化返回空对象')
        }
        
        // 保存 PAG 实例
        pagInstanceRef.current = PAG
        isInitializedRef.current = true
        console.log('PAG 初始化成功', PAG)
        return PAG
      } catch (error) {
        console.error('PAG 初始化失败:', error)
        isInitializedRef.current = false
        pagInstanceRef.current = null
        initPromiseRef.current = null
        throw error
      }
    })()

    return await initPromiseRef.current
  }, [])

  // 清理资源
  const cleanup = useCallback(() => {
    if (pagViewRef.current) {
      try {
        pagViewRef.current.destroy()
      } catch (error) {
        console.warn('清理 PAG 视图失败:', error)
      }
      pagViewRef.current = null
    }
    if (pagFileRef.current) {
      try {
        pagFileRef.current.destroy()
      } catch (error) {
        console.warn('清理 PAG 文件失败:', error)
      }
      pagFileRef.current = null
    }
    // 如果是动态创建的容器，移除它
    if (containerRef.current && containerRef.current.parentNode) {
      const parent = containerRef.current.parentNode
      if (parent === document.body) {
        document.body.removeChild(containerRef.current)
      }
    }
    containerRef.current = null
    canvasRef.current = null
    isPlayingRef.current = false
    setIsPlaying(false)
  }, [])

  // 播放 PAG 动画
  const play = useCallback(async (pagPath: string, container?: HTMLElement | string) => {
    try {
      // 确保 PAG 已初始化并获取 PAG 对象
      const PAG = await ensurePAGInitialized()
      
      if (!PAG) {
        throw new Error('PAG 未初始化，请检查 libpag 是否正确加载')
      }

      // 清理之前的动画
      cleanup()

      // 获取或创建容器元素
      let containerElement: HTMLElement | null = null
      let canvasElement: HTMLCanvasElement | null = null

      if (typeof container === 'string') {
        containerElement = document.getElementById(container) || document.querySelector(container) as HTMLElement
        // 如果容器是 canvas，直接使用
        if (containerElement instanceof HTMLCanvasElement) {
          canvasElement = containerElement
        } else {
          // 如果不是 canvas，创建一个 canvas 并添加到容器中
          canvasElement = document.createElement('canvas')
          containerElement.appendChild(canvasElement)
        }
      } else if (container) {
        containerElement = container
        if (container instanceof HTMLCanvasElement) {
          canvasElement = container
        } else {
          canvasElement = document.createElement('canvas')
          containerElement.appendChild(canvasElement)
        }
      } else {
        // 如果没有指定容器，创建一个默认容器和 canvas
        containerElement = document.createElement('div')
        containerElement.style.position = 'fixed'
        containerElement.style.top = '0'
        containerElement.style.left = '0'
        containerElement.style.width = '100%'
        containerElement.style.height = '100%'
        containerElement.style.zIndex = '9999'
        containerElement.style.pointerEvents = 'none'
        containerElement.style.display = 'flex'
        containerElement.style.alignItems = 'center'
        containerElement.style.justifyContent = 'center'
        document.body.appendChild(containerElement)
        
        canvasElement = document.createElement('canvas')
        containerElement.appendChild(canvasElement)
      }

      if (!canvasElement) {
        throw new Error('无法创建 canvas 元素')
      }

      containerRef.current = containerElement
      canvasRef.current = canvasElement

      // 加载 PAG 文件
      const response = await fetch(pagPath)
      if (!response.ok) {
        throw new Error(`加载 PAG 文件失败: ${response.statusText}`)
      }

      const buffer = await response.arrayBuffer()
      
      // 加载 PAG 文件
      const pagFile = await PAG.PAGFile.load(buffer)
      pagFileRef.current = pagFile

      // 设置 canvas 尺寸
      canvasElement.width = pagFile.width()
      canvasElement.height = pagFile.height()

      // 创建 PAG 视图
      const pagView = await PAG.PAGView.init(pagFile, canvasElement)
      pagViewRef.current = pagView

      // 设置循环
      if (loop) {
        pagView.setRepeatCount(0) // 0 表示无限循环
      } else {
        pagView.setRepeatCount(1) // 1 表示播放一次
      }

      // 监听播放完成
      pagView.addListener('onAnimationEnd', () => {
        isPlayingRef.current = false
        setIsPlaying(false)
        if (onComplete) {
          onComplete()
        }
        // 如果不是循环播放，清理资源
        if (!loop) {
          cleanup()
        }
      })

      // 开始播放
      await pagView.play()
      isPlayingRef.current = true
      setIsPlaying(true)

    } catch (error) {
      console.error('播放 PAG 动画失败:', error)
      isPlayingRef.current = false
      setIsPlaying(false)
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)))
      }
      cleanup()
    }
  }, [loop, onComplete, onError, cleanup])

  // 停止播放
  const stop = useCallback(() => {
    if (pagViewRef.current) {
      try {
        pagViewRef.current.stop()
      } catch (error) {
        console.warn('停止 PAG 播放失败:', error)
      }
    }
    cleanup()
  }, [cleanup])

  // 暂停播放
  const pause = useCallback(() => {
    if (pagViewRef.current && isPlayingRef.current) {
      try {
        pagViewRef.current.pause()
        isPlayingRef.current = false
        setIsPlaying(false)
      } catch (error) {
        console.warn('暂停 PAG 播放失败:', error)
      }
    }
  }, [])

  // 恢复播放
  const resume = useCallback(() => {
    if (pagViewRef.current && !isPlayingRef.current) {
      try {
        pagViewRef.current.resume()
        isPlayingRef.current = true
        setIsPlaying(true)
      } catch (error) {
        console.warn('恢复 PAG 播放失败:', error)
      }
    }
  }, [])

  // 组件卸载时清理
  useEffect(() => {
    return () => {
      cleanup()
    }
  }, [cleanup])

  return {
    play,
    stop,
    pause,
    resume,
    isPlaying,
    currentPAGView: pagViewRef.current,
  }
}
