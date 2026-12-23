package com.okgodoit.billionairekart

import android.app.GameManager
import android.os.PowerManager
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The rules behind what the app does with the phone around the game; the Android halves are tried on an emulator. */
class PhoneTest {
    @Test fun aPageThatHangsIsEndedAtTheSecondWordInARow() {
        val h = Hang()
        assertFalse(h.unresponsive(true)); assertTrue(h.unresponsive(true))
        h.responsive(); assertFalse("it answered in between", h.unresponsive(true))
        assertFalse("not in front, or still loading: the other clocks decide", h.unresponsive(false))
        assertFalse(h.unresponsive(true))
    }

    @Test fun savingPowerAndTheRateOfARace() {
        assertFalse(Power.thrifty("standard", false, "fair")); assertFalse(Power.thrifty("performance", false, "nominal"))
        assertTrue(Power.thrifty("battery", false, "nominal")); assertTrue(Power.thrifty("standard", true, "nominal")); assertTrue(Power.thrifty("performance", false, "serious"))
        val fast = listOf(60f, 90f, 120.00001f)
        assertEquals(120.00001f, RaceMode.rate(fast, slow = false)); assertEquals(60f, RaceMode.rate(fast, slow = true))
        assertEquals("nothing to choose", 0f, RaceMode.rate(listOf(60f), slow = false)); assertEquals(0f, RaceMode.rate(emptyList(), slow = true))
        assertEquals("a screen with only fast rates is left alone", 0f, RaceMode.rate(listOf(90f, 120f), slow = true))
    }

    @Test fun heatAndBatterySaverChangeTheRunningRaceIndependentlyWithoutAPause() {
        val events = mutableListOf<Pair<String, JSONObject>>()
        val requests = mutableListOf<Float>()
        lateinit var state: Power.State
        state = Power.State(true, { name, fields -> events += name to fields }) {
            requests += RaceMode.rate(listOf(60f, 120f), state.thrifty)
        }
        state.update(GameManager.GAME_MODE_PERFORMANCE, false, PowerManager.THERMAL_STATUS_NONE, tell = false)
        assertTrue(events.isEmpty())
        state.tell()
        assertEquals("performance", events.first().second.getString("mode"))
        state.update(status = PowerManager.THERMAL_STATUS_SEVERE)
        assertEquals("serious", events.last().second.getString("thermal"))
        state.update(saver = true)
        state.update(status = PowerManager.THERMAL_STATUS_NONE)
        assertTrue("saver still on", state.thrifty)
        state.update(saver = false)
        state.update(saver = true)
        state.update(status = PowerManager.THERMAL_STATUS_CRITICAL)
        state.update(saver = false)
        assertTrue("still hot", state.thrifty)
        val count = events.size
        state.update(status = -1)
        state.update(status = PowerManager.THERMAL_STATUS_CRITICAL)
        assertEquals("unknown and duplicate readings do not undo the last callback", count, events.size)
        state.update(status = PowerManager.THERMAL_STATUS_NONE)
        assertEquals(listOf(120f, 60f, 60f, 60f, 120f, 60f, 60f, 60f, 120f), requests)
        assertEquals(listOf(false, false, true, true, false, true, true, false, false),
            events.filter { it.first == "device.power" }.map { it.second.getBoolean("lowPower") })
        assertFalse(state.current("phone").getBoolean("lowPower"))
        assertEquals("nominal", state.current("phone").getString("thermal"))
    }

    private fun change(other: Boolean? = null, quiet: Boolean? = null) = SoundRules.Change(other, quiet)

    @Test fun thePlayersMusicGoesOnAndACallPausesTheGame() {
        val r = SoundRules()
        assertEquals("music plays already", change(other = true), r.arrived(playing = true, call = false))
        assertEquals(change(quiet = true), r.call(true)); assertEquals(change(quiet = false), r.call(false))
        assertEquals("the same when the game comes back", change(), r.arrived(playing = true, call = false))
        assertEquals("it ended while the game was away", change(other = false), r.arrived(playing = false, call = false))
        // a call with the game holding the focus: two words for one thing, and one pause
        assertEquals(change(quiet = true), r.focusAway()); assertEquals(change(), r.call(true))
        assertEquals("the end of the call counts for both", change(quiet = false), r.call(false)); assertEquals(change(), r.focusBack(inCall = false))
        assertEquals("the player starts music from the shade: no pause", change(other = true), r.focusTaken())
        assertEquals(change(quiet = true), r.unplugged()); assertEquals("and plays on", change(quiet = false), r.touched())
        assertEquals("opened during a call", change(other = false, quiet = true), r.arrived(playing = true, call = true))
        assertEquals(change(), r.focusDelayed())
        assertEquals("still waiting for Android", change(), r.call(false))
        assertEquals(change(quiet = false), r.focusBack(inCall = false))
        r.arrived(playing = false, call = true)
        r.focusDelayed()
        assertEquals("gain before hangup", change(), r.focusBack(inCall = true))
        assertEquals(change(quiet = false), r.call(false))
        r.arrived(playing = false, call = true)
        r.focusDelayed()
        assertEquals("no mode listener on older phones", change(quiet = false), r.focusBack(inCall = false))
    }

    private fun state(members: Int, phase: String = "lobby", joined: String? = null, public: Boolean = false, code: String = "BCDF") =
        Room.of(JSONObject().put("code", code).put("members", members).put("phase", phase).put("joined", joined ?: JSONObject.NULL).put("public", public).put("holdMs", 1_200_000))

    /** The page says holdMs 0 for a room that only the Players screen opened (src/platform/rooms.js). */
    @Test fun aRoomThatNobodyAskedForIsKeptQuiet() {
        val room = JSONObject().put("code", "BCDF").put("members", 1).put("phase", "lobby")
        assertFalse(Room.of(room.put("holdMs", 0))!!.calls)
        assertTrue("somebody was invited", Room.of(room.put("holdMs", 1_200_000))!!.calls)
        assertFalse("strangers", Room.of(room.put("public", true))!!.calls)
    }

    @Test fun whatIsNewsAboutARoom() {
        val alone = state(1)!!
        assertEquals(Room.News.Joined("Sam"), state(2, joined = "Sam")!!.newsSince(alone))
        assertNull("the name stays until somebody else comes", state(2, joined = "Sam")!!.newsSince(state(2, joined = "Sam")!!))
        assertEquals("one left and another came", Room.News.Joined("Ana"), state(2, joined = "Ana")!!.newsSince(state(2, joined = "Sam")!!))
        assertNull("somebody left", alone.newsSince(state(2, joined = "Sam")!!.copy(joined = null)))
        assertEquals(Room.News.Starting, state(2, "track", "Sam")!!.newsSince(state(2, joined = "Sam")!!))
        assertNull(state(2, "racing")!!.newsSince(state(2, "track")!!))
        assertNull("strangers are no news", state(2, public = true)!!.newsSince(alone)); assertNull(state(2, code = "GHJK")!!.newsSince(alone))
        for (bad in listOf("bcdf", "AEIO", "BCD", "BCDFG", "../x")) assertNull(bad, state(1, code = bad))
        assertNull(Room.of(null))
    }

    @Test fun theServersWordAboutARoom() {
        val alone = state(1)!!
        fun says(json: String) = Room.ofNews(JSONObject(json), alone)
        val two = says("""{"members":2,"phase":"lobby","again":false,"gone":false,"last":{"n":1,"name":null},"capacity":8}""")!!
        assertEquals("no name typed", Room.News.Joined(null), two.newsSince(alone))
        val first = says("""{"members":1,"phase":"lobby","again":true,"gone":false,"last":{"n":3,"name":"Sam"},"capacity":8}""")!!
        assertNull("the first answer only brings the count", first.newsSince(alone))
        assertEquals("out and in again", Room.News.Joined("Ana"), Room.ofNews(JSONObject("""{"members":1,"phase":"lobby","last":{"n":4,"name":"Ana"}}"""), first)!!.newsSince(first))
        assertNull(says("""{"members":0,"phase":"lobby","gone":true,"last":null}"""))
        val retry = Room.ofNews(JSONObject("""{"members":0,"phase":"","again":true}"""), two)!!
        assertEquals("a restart does not clear the count", two, retry)
        assertNull("no false arrival on reconnect", two.newsSince(retry))
        assertNull("without the token there is no name and no count", says("""{"members":1,"phase":"lobby","again":true,"last":null}""")!!.newsSince(alone))
    }

    @Test fun androidCanReturnToAnInterruptedInvitationUnlessThePlayerOpenedSomethingElse() {
        val origin = "http://localhost:5210"
        val seat = Room.Seat("BCDF", 1_200_000, origin)
        val other = "$origin/r/GHJK"
        assertEquals("$origin/?go=online&room=BCDF", seat.launch(origin, 400, null))
        assertEquals(other, seat.launch(origin, 400, other))
        assertNull(seat.launch("http://localhost:5212", 400, null))
        assertNull(seat.launch(origin, 1_200_000, null))
        assertNull(seat.copy(until = Long.MAX_VALUE).launch(origin, 400, null))
        assertNull(seat.copy(code = "BCDF&go=gp").launch(origin, 400, null))
    }

    @Test fun aNameFromTheDevicesName() {
        assertEquals("Sam", PlayerName.from("Sam’s Galaxy S24")); assertEquals("Zoë", PlayerName.from("Zoë's Pixel 9")); assertEquals("Sam", PlayerName.from("Sam Miller's Phone"))
        assertEquals("James", PlayerName.from("James' Pixel")); assertEquals("Jean-Luc", PlayerName.from("Jean-Luc's phone"))
        for (none in listOf(null, "", "Pixel 9 Pro", "Galaxy S24 Ultra", "sdk_gphone64_arm64", "Kids' Tablet", "My phone's name", "The Millers' TV", "Sam's", "x's y", "Living Room TV")) assertNull(none, PlayerName.from(none))
    }

    @Test fun onlyEditingAFriendsRoomNameGetsAnOptionalFirstName() {
        var reads = 0
        fun offer(form: String = "phone", screen: String = "privateName", active: Boolean = true) =
            PlayerName.offer(form, screen, active) { reads++; "Zoë Lee’s phone" }
        for (screen in listOf("title", "online", "onlinePublic", "onlineJoin", "pad", "race")) assertNull(offer(screen = screen))
        assertNull(offer(active = false))
        assertNull(offer(form = "tv"))
        assertEquals(0, reads)
        // the name's own screen, and the player's row in the room, where copies from before 18 December have it
        for ((form, screen) in listOf("phone" to "privateName", "tablet" to "privateName", "desktop" to "privateName", "phone" to "onlineRoom")) {
            val reply = offer(form, screen)!!
            assertEquals(1, reply.length())
            assertEquals("Zoë", reply.getString("name"))
        }
        for (device in listOf(null, "Tablet", "user123’s phone", "Fixture.Test’s phone", "sam@example.com’s phone", "AveryLongNameThatDoesNotFit’s tablet")) {
            val reply = PlayerName.offer("phone", "privateName", true) { device }!!
            assertTrue(reply.has("name") && reply.isNull("name"))
        }
        assertTrue(PlayerName.offer("tablet", "privateName", true) { throw SecurityException() }!!.isNull("name"))
    }

    @Test fun theMenuUnderTheIcon() {
        val words = object : Shortcuts.Words {
            override fun room(title: String) = "room" to title
            override fun cup(title: String, race: Int, races: Int) = "cup" to "$title $race/$races"
            override fun trial(name: String, best: String?) = name to "$name $best"
        }
        val all = JSONObject("""{"room":{"code":"BCDF","title":"Sam’s room"},"cup":{"title":"Unicorn Cup","race":3,"races":4},"track":{"id":"crypto-cove","name":"Crypto Cove","best":83.4561}}""")
        fun items(o: JSONObject) = Shortcuts.items(o, words)
        assertEquals("two fit beside the fixed ones, the most pressing first", listOf("?go=online&room=BCDF", "?go=cup"), items(all).map { it.query })
        all.put("room", JSONObject.NULL)
        assertEquals(listOf("Unicorn Cup 3/4", "Crypto Cove 1:23.456"), items(all).map { it.long }); assertEquals("?go=trial&track=crypto-cove", items(all)[1].query)
        assertTrue(items(JSONObject("""{"room":{"code":"x&y"},"cup":null,"track":{"id":"../x","name":"X"}}""")).isEmpty()); assertTrue(items(JSONObject()).isEmpty())
    }

    @Test fun aGameServiceHearsOnlyWhatIsWellFormed() {
        val s = FakeGameServices(); val answers = mutableListOf<JSONObject>()
        fun say(cmd: String, args: String) = GameServices.command(s, cmd, JSONObject(args)) { answers += it }
        assertTrue(say("services.status", "{}")); assertTrue(answers.single().getBoolean("signedIn"))
        say("achievement.unlock", """{"id":"first_win"}"""); say("achievement.unlock", """{"id":"<x>"}"""); say("leaderboard.submit", """{"board":"trial.crypto-cove","value":83456}"""); say("leaderboard.submit", """{"board":"trial.crypto-cove","value":-1}""")
        assertEquals("""["unlock first_win","submit trial.crypto-cove 83456"]""", s.log.toString())
        assertFalse(say("store.set", "{}"))
        assertEquals("https://x/r/BCDF", StorePieces.link("utm_source=x&room=BCDF", "https://x")); assertNull(StorePieces.link("room=../a", "https://x")); assertNull(StorePieces.link(null, "https://x"))
    }

    @Test fun aLightHasAPlainColor() {
        assertEquals(0xffff8000.toInt(), PadLights.color("#ff8000"))
        for (bad in listOf(null, "red", "#fff", 5, "#ff80000")) assertNull(PadLights.color(bad))
    }
}
