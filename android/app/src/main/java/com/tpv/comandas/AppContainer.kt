package com.tpv.comandas

import android.content.Context
import com.tpv.comandas.data.Prefs
import com.tpv.comandas.data.network.ApiClient
import com.tpv.comandas.data.network.SocketManager
import kotlinx.coroutines.flow.MutableStateFlow

/** Contenedor de dependencias manual: la app es pequeña y no necesita Hilt. */
class AppContainer(context: Context) {
    val prefs = Prefs(context.applicationContext)
    /** Mensaje para la pantalla de entrada cuando el TPV cierra la sesión de este móvil */
    val sessionEnded = MutableStateFlow<String?>(null)
    val apiClient = ApiClient(prefs) { message -> sessionEnded.value = message }

    fun newSocketManager(): SocketManager = SocketManager(prefs.serverUrl)
}
