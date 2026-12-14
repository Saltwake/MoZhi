<script setup>
import { ref, onMounted, onBeforeUnmount } from "vue";
import { mountMozhi } from "@mozhi/react/embed";
const box = ref(null);
let instance;
onMounted(() => {
  instance = mountMozhi(box.value, { mode: "notebook", workspaceId: "vue-example", features: { ai: false } });
});
onBeforeUnmount(() => instance?.destroy());
</script>

<template><div ref="box" style="height: 640px"></div></template>
