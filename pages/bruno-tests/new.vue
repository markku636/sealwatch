<script setup lang="ts">
// 計劃書 docs/plans/20261212-0010-bruno-suite-as-monitor.md P3：Bruno 測試套件已併入監控（型別 bruno-suite），
// 這個舊網址轉到新增 bruno-suite 監控（表單內可匯入 collection）。/bruno-tests/:id 仍保留為 collection 的步驟編輯與報告頁。
definePageMeta({ middleware: ['auth'] })
const localePath = useLocalePath()
await navigateTo(localePath({ path: '/monitors/add', query: { type: 'bruno-suite' } }), { replace: true })
</script>

<template>
  <div />
</template>
