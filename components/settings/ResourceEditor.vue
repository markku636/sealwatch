<script setup lang="ts">
const props=defineProps<{kind:'notification'|'proxy'|'dockerHost'|'remoteBrowser';resource?:any;loading?:boolean}>()
const emit=defineEmits<{save:[input:any];cancel:[]}>()
const {t}=(useI18n as any)()
const form=reactive<Record<string,any>>({}),clear=ref<string[]>([]),replaceConfig=ref(false),headers=ref('{}'),testing=ref(false),result=ref(''),testEvent=ref<'up'|'down'>('up')
const paths={notification:'notifications',proxy:'proxies',dockerHost:'docker-hosts',remoteBrowser:'remote-browsers'}
const secretFields=computed(()=>props.kind==='notification'?['config']:props.kind==='proxy'?['host','username','password']:props.kind==='dockerHost'?['dockerDaemon','connectionUrl']:['url'])
const configPlaceholders:Record<string,string>={webhookUrl:'https://discord.com/api/webhooks/...',url:'https://example.com/notify',agentHint:'例如：請在 5 分鐘內回報處理進度',content:'例如：<@&roleId> 或 <#channelId>',monitorUrlBase:'https://uptime.markkulab.net/monitors/',to:'ops@example.com, oncall@example.com'}
const configFields=computed(()=>form.type==='webhook'?[['url',t('Webhook URL')],['body',t('Custom body (optional)')]]:form.type==='discord'?[['webhookUrl',t('Discord webhook URL')],['username',t('Bot display name')],['agentHint',t('Agent instruction (DOWN alerts only)')],['content','Message content (e.g. @mention)'],['monitorUrlBase',t('Monitor URL base (optional)')]]:form.type==='slack'?[['webhookUrl',t('Slack webhook URL')],['channel',t('Channel')]]:form.type==='telegram'?[['botToken',t('Bot token')],['chatId',t('Chat ID')]]:form.type==='email'?[['to',t('Recipient emails (comma separated)')]]:[['channelAccessToken',t('Channel access token')],['userId',t('User ID')]])
const editing=computed(()=>!!props.resource?.id)
watch(()=>props.resource,()=>{
  for(const key of Object.keys(form))delete form[key]
  Object.assign(form,{name:'',active:true,type:'webhook',isDefault:false,protocol:'http',port:8080,auth:false,dockerType:'socket',config:{},...Object.fromEntries(Object.entries(props.resource||{}).filter(([key])=>!secretFields.value.includes(key)))})
  for(const key of secretFields.value)if(key!=='config')form[key]=''
  form.config={};clear.value=[];headers.value='{}';replaceConfig.value=!editing.value;result.value=''
},{immediate:true})
watch(()=>form.type,(next,previous)=>{if(previous!==undefined&&next!==previous){form.config={};headers.value='{}';replaceConfig.value=true}})
const configPlaceholder=(key:string)=>({
  url:'https://example.com/notify',
  to:'ops@example.com, oncall@example.com',
  webhookUrl:'https://discord.com/api/webhooks/…',
  agentHint:'Hermes agent：請檢查 DNS／TLS／HTTP 並回報處置',
  content:'<@userId>／<@&roleId>／<#channelId>',
  monitorUrlBase:'https://uptime.example.com/monitors/'
} as Record<string,string>)[key]||''
function payload(){
  const fields=props.kind==='notification'?['name','type','active','isDefault']:props.kind==='proxy'?['protocol','port','auth','active','isDefault']:props.kind==='dockerHost'?['name','dockerType','active']:['name','active']
  const input:any=Object.fromEntries(fields.map(key=>[key,form[key]]))
  if(props.kind==='notification'&&replaceConfig.value){input.config={...form.config};if(form.type==='webhook'){const parsed=JSON.parse(headers.value);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('Headers must be a JSON object');input.config.headers=parsed}}
  for(const key of secretFields.value)if(key!=='config'&&(!editing.value||form[key]!==''))input[key]=form[key]
  if(clear.value.length)input.clearSecrets=[...clear.value]
  return input
}
function save(){try{result.value='';emit('save',payload())}catch{result.value=t('Invalid configuration JSON')}}
async function test(){testing.value=true;result.value='';try{
  const input=payload(),body:any=editing.value?{id:props.resource.id,overrides:input}:input
  if(props.kind==='notification')body.eventStatus=testEvent.value
  const response:any=await $fetch(`/api/v1/${paths[props.kind]}/test`,{method:'POST',body})
  result.value=(props.kind==='notification'?`${testEvent.value.toUpperCase()} alert → `:'')+(response.code||'CONNECTION_FAILED')
}catch(error:any){result.value=error.data?.message||'CONNECTION_FAILED'}finally{testing.value=false}}
</script>
<template>
<form class="space-y-4" @submit.prevent="save">
  <p class="text-sm">{{ $t('Stored credentials are write-only. Leave blank to keep them, enter replacement values, or select a field to clear.') }}</p>
  <label v-if="kind!=='proxy'" class="block">{{ $t('Name') }}<input v-model="form.name" :aria-label="$t('Name')" required maxlength="200" class="input-field mt-1" /></label>
  <template v-if="kind==='notification'">
    <label class="block">{{ $t('Provider') }}<CommonAppNativeSelect v-model="form.type" :aria-label="$t('Provider')" class="select-field mt-1"><option v-for="value in ['webhook','discord','slack','telegram','line','email']" :key="value" :value="value">{{value}}</option><option v-if="!['webhook','discord','slack','telegram','line','email'].includes(form.type)" :value="form.type">{{$t('{type} (unsupported)', { type: form.type })}}</option></CommonAppNativeSelect></label>
    <p class="text-sm">{{ $t('Supported delivery: webhook, Discord, Slack, Telegram, LINE Messaging API and email (requires operator-configured SMTP relay). Other providers are unavailable.') }}</p>
    <label class="block">{{ $t('Test event') }}<CommonAppNativeSelect v-model="testEvent" :aria-label="$t('Test event status')" class="select-field mt-1"><option value="up">{{ $t('UP (recovery)') }}</option><option value="down">{{ $t('DOWN (alert)') }}</option></CommonAppNativeSelect><span class="text-xs text-secondary">{{ $t('DOWN sends agent instructions and alert-only content.') }}</span></label>
    <label v-if="editing" class="flex gap-2"><input v-model="replaceConfig" type="checkbox" :aria-label="$t('Replace stored configuration')" />{{ $t('Replace stored configuration') }}</label>
    <fieldset v-if="replaceConfig" class="space-y-3">
      <label v-for="field in configFields" :key="field[0]" class="block">{{field[1]}}<input v-model="form.config[field[0]!]" :aria-label="field[1]" :type="/token/i.test(field[0]!)?'password':'text'" :placeholder="configPlaceholder(field[0]!)" autocomplete="off" maxlength="8192" class="input-field mt-1" /></label>
      <p v-if="form.type==='discord'" class="text-xs text-secondary">Agent instruction 只在 DOWN 告警出現；Message content 可放 @提及；Monitor URL base 會把監測 ID 變成可點擊標題。</p>
      <label v-if="form.type==='discord'" class="flex gap-2 text-sm"><input v-model="form.config.mentionEveryone" type="checkbox" :aria-label="$t('Allow everyone mention')" />Allow @everyone / @here (off by default)</label>
      <label v-if="form.type==='webhook'" class="block">{{ $t('Headers (JSON)') }}<textarea v-model="headers" :aria-label="$t('Headers (JSON)')" class="input-field mt-1" rows="3" maxlength="32768" /></label>
    </fieldset>
  </template>
  <template v-if="kind==='proxy'">
    <label class="block">{{ $t('Protocol') }}<CommonAppNativeSelect v-model="form.protocol" :aria-label="$t('Protocol')" class="select-field"><option v-for="value in ['http','https','socks','socks5']" :value="value">{{value}}</option></CommonAppNativeSelect></label>
    <label class="block">{{ $t('Port') }}<input v-model.number="form.port" :aria-label="$t('Port')" type="number" min="1" max="65535" class="input-field" /></label>
    <label class="flex gap-2"><input v-model="form.auth" type="checkbox" />{{ $t('Authentication') }}</label>
  </template>
  <label v-if="kind==='dockerHost'" class="block">{{ $t('Connection type') }}<CommonAppNativeSelect v-model="form.dockerType" :aria-label="$t('Connection type')" class="select-field"><option value="socket">{{ $t('Socket') }}</option><option value="tcp">TCP</option></CommonAppNativeSelect></label>
  <template v-if="kind!=='notification'">
    <div v-for="field in secretFields" :key="field">
      <label class="block">{{field}}<input v-model="form[field]" :aria-label="field" :type="field==='password'?'password':'text'" autocomplete="off" maxlength="8192" class="input-field mt-1" :placeholder="resource?.configured?.[field]?$t('Configured — leave blank to preserve'):''" /></label>
      <label v-if="editing" class="flex gap-2 text-sm"><input v-model="clear" type="checkbox" :value="field" :aria-label="$t('Clear {field}', { field })" />{{ $t('Clear {field}', { field }) }} <span v-if="resource?.configured?.[field]">{{ $t('(configured)') }}</span></label>
    </div>
  </template>
  <label v-if="editing&&kind==='notification'" class="flex gap-2"><input v-model="clear" type="checkbox" value="config" :aria-label="$t('Clear config')" />{{ $t('Clear stored configuration') }} <span v-if="resource?.configured?.config">{{ $t('(configured)') }}</span></label>
  <label class="flex gap-2"><input v-model="form.active" type="checkbox" :aria-label="$t('Active')" />{{ $t('Active') }}</label>
  <label v-if="kind==='notification'||kind==='proxy'" class="flex gap-2"><input v-model="form.isDefault" type="checkbox" />{{ $t('Default for this workspace') }}</label>
  <p v-if="result" role="status">{{result}}</p>
  <div class="flex flex-wrap gap-2"><button class="btn btn-primary" type="submit" :disabled="loading">{{ $t('Save resource') }}</button><button v-if="kind!=='proxy'" class="btn btn-secondary" type="button" :disabled="testing||loading" @click="test">{{testing?$t('mcpTesting'):$t('Test connection')}}</button><button class="btn btn-secondary" type="button" @click="emit('cancel')">{{ $t('Cancel') }}</button></div>
</form>
</template>
