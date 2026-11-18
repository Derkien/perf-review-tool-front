<template>
  <div class="login">
    <Card style="width: 380px">
      <template #title>Perf Review Tool</template>
      <template #content>
        <div v-if="mode === 'dev'" class="flex-col gap-8">
          <label class="flex-col">
            <span>Тестовый пользователь (демо-мир сида)</span>
            <Select v-model="demoUser" :options="DEMO_USERS" option-label="label"
                    placeholder="Выберите — email и роль подставятся" @change="onDemoPick" />
          </label>
          <label class="flex-col">
            <span>Или email вручную</span>
            <InputText v-model="email" placeholder="you@itgri.ru" />
          </label>
          <label class="flex-col">
            <span>Роль (локальный режим)</span>
            <Select v-model="role" :options="roles" />
          </label>
          <Button label="Войти" :loading="busy" @click="login" />
          <small class="muted">Роль применяется к вашему пользователю в локальной БД.</small>
        </div>
        <div v-else class="flex-col gap-8">
          <p class="muted">Вход через корпоративный Keycloak.</p>
          <Button label="Войти через SSO" :loading="busy" @click="login" />
        </div>
      </template>
    </Card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Card from 'primevue/card'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { useRoute } from 'vue-router'
import { homeForAuth } from '../router'
import { useAuth } from '../stores/auth'
import { errMsg } from '../api/errors'
import { useToast } from 'primevue/usetoast'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const toast = useToast()
const mode = ref('dev')
const email = ref('admin@itgri.ru')
const role = ref('admin')

// демо-мир scripts/seed_demo.py (api): выбор подставляет email+роль
const DEMO_USERS = [
  { label: 'CTO — Ванков Сергей', email: 'cto_v@itgri.ru', role: 'cto' },
  { label: 'Head/функц. — Самородский Иван', email: 'samorodskiy_i_v@itgri.ru', role: 'functional-manager' },
  { label: 'Тимлид Android — Ковалёв Тимур', email: 'kovalev_t_p@itgri.ru', role: 'line-manager' },
  { label: 'Тимлид QA — Гриценко Ольга', email: 'gritsenko_o_v@itgri.ru', role: 'line-manager' },
  { label: 'Тимлид Backend — Логинов Пётр', email: 'loginov_p_a@itgri.ru', role: 'line-manager' },
  { label: 'Backend-разработчик — Бэкендов Борис', email: 'backendov_b_b@itgri.ru', role: 'employee' },
  { label: 'Android-разработчик — Дзюба Владимир', email: 'dziuba_v_s@itgri.ru', role: 'employee' },
  { label: 'Android-разработчик — Маслов Егор', email: 'maslov_e_d@itgri.ru', role: 'employee' },
  { label: 'Тестировщик — Косарев Иван', email: 'kosarev_i_n@itgri.ru', role: 'employee' },
  { label: 'Админ', email: 'admin@itgri.ru', role: 'admin' },
]
const demoUser = ref<{ label: string; email: string; role: string } | null>(null)

function onDemoPick() {
  if (demoUser.value) {
    email.value = demoUser.value.email
    role.value = demoUser.value.role
  }
}

const roles = ['admin', 'cto', 'line-manager', 'functional-manager', 'employee']
const busy = ref(false)

onMounted(async () => {
  mode.value = await auth.loadAuthMode()
})

async function login() {
  busy.value = true
  try {
    if (mode.value === 'dev') {
      await auth.devLogin(email.value.trim().toLowerCase(), role.value)
    } else {
      window.location.href = '/api/v1/auth/login-redirect'
      return
    }
    // возврат на прямую ссылку, по которой пришли до авторизации
    const redirect = typeof route.query.redirect === 'string'
      && String(route.query.redirect).startsWith('/') ? String(route.query.redirect) : null
    router.replace(redirect || homeForAuth(auth.can))
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Не удалось войти', detail: errMsg(e), life: 5000 })
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.login { height: 100vh; display: flex; align-items: center; justify-content: center; }
.flex-col { display: flex; flex-direction: column; gap: 10px; }
.gap-8 { gap: 12px; }
</style>
