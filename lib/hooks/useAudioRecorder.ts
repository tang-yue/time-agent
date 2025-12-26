import { useRef, useState, useCallback } from 'react';
import { Recorder } from '../classServices/recorder';

// 缓冲区大小
const BUFFER_SIZE = 100000

// VAD 配置
const SILENCE_THRESHOLD = 0.01      // 静音阈值（RMS值）
const SILENCE_DURATION = 3000       // 静音持续时间（毫秒）
const SPEECH_THRESHOLD = 0.09       // 语音阈值（高于此值认为有声音）

type UseAudioRecorderParams = {
  onAudioRecorded: (base64: string) => void;
  onSilence?: () => void;           // 静音1秒后回调
  onNonSilence?: () => void;        // 静音后首次讲话回调
};

export default function useAudioRecorder({ 
  onAudioRecorded,
  onSilence,
  onNonSilence 
}: UseAudioRecorderParams) {
  const audioRecorder = useRef<Recorder | null>(null);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);

  // VAD 状态管理
  const silenceStartTimeRef = useRef<number | null>(null);
  const isSilentRef = useRef<boolean>(true);  // 初始状态为静音
  const lastVADCheckTimeRef = useRef<number>(0);
  const VAD_CHECK_INTERVAL = 100;  // VAD检测间隔（毫秒），避免过于频繁

  // 使用 ref 存储 buffer，避免闭包问题
  const bufferRef = useRef<Uint8Array>(new Uint8Array());

  const appendToBuffer = (newData: Uint8Array) => {
    const currentBuffer = bufferRef.current;
    const newBuffer = new Uint8Array(currentBuffer.length + newData.length);
    newBuffer.set(currentBuffer);
    newBuffer.set(newData, currentBuffer.length);
    bufferRef.current = newBuffer;
  };

  // 发送当前 buffer 中的所有数据（用于静音时立即发送）
  const flushBuffer = useCallback(() => {
    const currentBuffer = bufferRef.current;
    if (currentBuffer.length > 0) {
      // 复制当前 buffer 的所有数据
      const toSend = new Uint8Array(currentBuffer);
      // 清空 buffer
      bufferRef.current = new Uint8Array(0);

      // 转换为 base64 并发送
      try {
        const regularArray = String.fromCharCode(...toSend);
        const base64 = btoa(regularArray);
        console.log(`静音触发，立即发送已积攒的音频片段，大小: ${toSend.length} 字节`);
        onAudioRecorded(base64);
      } catch (error) {
        console.error('发送音频数据失败:', error);
      }
    }
  }, [onAudioRecorded]);

  // 计算音频能量（RMS - Root Mean Square）
  const calculateRMS = useCallback((audioData: Int16Array): number => {
    if (audioData.length === 0) return 0;
    
    let sum = 0;
    for (let i = 0; i < audioData.length; i++) {
      const normalized = audioData[i] / 32768.0;  // 归一化到 [-1, 1]
      sum += normalized * normalized;
    }
    return Math.sqrt(sum / audioData.length);
  }, []);

  const handleAudioData = (data: Iterable<number>) => {
    // console.log(data, 'data----data00000')

    const uint8Array = new Uint8Array(data);
    const now = Date.now();

    // 先添加数据到 buffer（确保数据被保存）
    appendToBuffer(uint8Array);

    // VAD 检测（限制检测频率）
    if (now - lastVADCheckTimeRef.current >= VAD_CHECK_INTERVAL) {
      lastVADCheckTimeRef.current = now;

      // 转换为 Int16Array 进行能量计算
      // 注意：数据是 Int16Array，但通过 Iterable<number> 传递，需要重新构造
      try {
        const int16Array = new Int16Array(
          uint8Array.buffer,
          uint8Array.byteOffset,
          uint8Array.length / 2
        );

        // 计算音频能量
        const rms = calculateRMS(int16Array);

        // VAD 检测逻辑
        if (rms < SILENCE_THRESHOLD) {
          // 检测到静音
          if (silenceStartTimeRef.current === null) {
            silenceStartTimeRef.current = now;
          } else {
            const silenceDuration = now - silenceStartTimeRef.current;
            if (silenceDuration >= SILENCE_DURATION && !isSilentRef.current) {
              // 静音超过阈值，且之前不是静音状态
              isSilentRef.current = true;
              
              // 在触发 onSilence 回调之前，先发送已积攒的音频片段（包括当前数据）
              flushBuffer();
              
              console.log('检测到静音，已发送积攒的音频片段，触发 onSilence 回调');
              setTimeout(() => {
                onSilence?.();
              }, 1000);
            }
          }
        } else if (rms >= SPEECH_THRESHOLD) {
          // 检测到有声音（超过语音阈值）
          if (isSilentRef.current) {
            // 从静音状态转为有声音
            isSilentRef.current = false;
            console.log('检测到用户开始讲话，触发 onNonSilence 回调');
            onNonSilence?.();
          }
          silenceStartTimeRef.current = null;  // 重置静音计时
        }
      } catch (error) {
        // 如果数据长度不足，忽略VAD检测
        console.warn('VAD检测失败，数据可能不完整:', error);
      }
    }

    // 检查 buffer 是否达到 BUFFER_SIZE（兜底逻辑：如果没有触发静音，则定期发送）
    const currentBuffer = bufferRef.current;
    if (currentBuffer.length >= BUFFER_SIZE) {
      const toSend = new Uint8Array(currentBuffer.slice(0, BUFFER_SIZE));
      bufferRef.current = new Uint8Array(currentBuffer.slice(BUFFER_SIZE));

      const regularArray = String.fromCharCode(...toSend);
      const base64 = btoa(regularArray);

      console.log(`Buffer 达到 ${BUFFER_SIZE} 字节，发送音频片段`);
      onAudioRecorded(base64);
    }
  };

  const start = async () => {
    try {
      // console.log('start----start00000')
      // 重置 buffer
      bufferRef.current = new Uint8Array(0);
      
      if (!audioRecorder.current) {
        console.log(audioRecorder.current, 'audioRecorder.current----audioRecorder.current00000')
        audioRecorder.current = new Recorder(handleAudioData);
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      await audioRecorder.current.start(stream);
      setMediaRecorder(audioRecorder.current.mediaRecorder);
    } catch (error) {
      console.error('Failed to start audio recorder:', error);
      throw error;
    }
  };

  const stop = async () => {
    // 停止前，发送剩余的音频数据
    flushBuffer();
    await audioRecorder.current?.stop();
    setMediaRecorder(null);
    // 重置 buffer
    bufferRef.current = new Uint8Array(0);
  };

  return { start, stop, mediaRecorder };
}
