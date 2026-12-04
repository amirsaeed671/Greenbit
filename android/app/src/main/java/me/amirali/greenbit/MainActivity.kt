package me.amirali.greenbit

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import me.amirali.greenbit.bridge.GreenbitPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(GreenbitPlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun onResume() {
        super.onResume()
        AppState.foreground = true
    }

    override fun onPause() {
        AppState.foreground = false
        super.onPause()
    }
}
