package sandbox

import "testing"

func TestReportString(t *testing.T) {
	if got, want := (Report{}).String(), "user=unchanged no_new_privs=off caps=kept landlock=off seccomp=off"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	r := Report{UserSwitched: true, NoNewPrivs: true, Seccomp: true, CapsDropped: true, LandlockABI: 6}
	if got, want := r.String(), "user=switched no_new_privs=on caps=dropped landlock=abi6 seccomp=on"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if (Report{}).Active() || !r.Active() {
		t.Error("Active")
	}
}
