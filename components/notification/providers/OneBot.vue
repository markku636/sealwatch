<script setup lang="ts">
/**
 * OneBot Notification Provider (QQ)
 */

interface Config {
  onebotHttpAddr?: string
  onebotAccessToken?: string
  onebotMsgType?: string
  onebotReceiverId?: string
}

const { t } = (useI18n as any)()

const config = defineModel<Config>({ default: () => ({}) })

const emit = defineEmits<{
  (e: 'update:modelValue', value: Config): void
}>()

const localConfig = computed({
  get: () => config.value,
  set: (value: Config) => emit('update:modelValue', value)
})

const msgTypeOptions = computed(() => [
  { label: t('Private Message'), value: 'private' },
  { label: t('Group Message'), value: 'group' }
])
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="$t('OneBot HTTP Address')" required>
      <UInput
        v-model="localConfig.onebotHttpAddr"
        placeholder="http://127.0.0.1:5700"
        required
      />
    </UFormField>

    <UFormField :label="$t('Access Token')">
      <UInput
        v-model="localConfig.onebotAccessToken"
        type="password"
        :placeholder="$t('Optional access token')"
      />
    </UFormField>

    <UFormField :label="$t('Message Type')" required>
      <CommonAppSelect
        v-model="localConfig.onebotMsgType"
        value-key="value"
        :items="msgTypeOptions"
      />
    </UFormField>

    <UFormField :label="localConfig.onebotMsgType === 'group' ? $t('Group ID') : $t('QQ Number')" required>
      <UInput
        v-model="localConfig.onebotReceiverId"
        :placeholder="localConfig.onebotMsgType === 'group' ? $t('Group ID') : $t('QQ Number')"
        required
      />
    </UFormField>
  </div>
</template>
