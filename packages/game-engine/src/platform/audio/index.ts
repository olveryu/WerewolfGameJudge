/** Shared authoritative audio-queue state machine (queue / ack) and the narration hold that gates commands while it plays. */

export {
  acknowledgeAudioQueue,
  type AudioAckResult,
  type AudioEffect,
  type AudioQueueSlice,
  NIGHT_END_AUDIO_KEY,
  parseAudioBatchId,
  queueAudioBatch,
} from './audioQueue';
export { guardNarrationHold, type NarrationHold, type NarrationHoldPolicy } from './narrationHold';
