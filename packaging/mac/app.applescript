on run
	do shell script quoted form of (POSIX path of (path to resource "start.sh"))
end run

on reopen
	do shell script "/usr/bin/open http://localhost:3000/m/live"
end reopen

on quit
	do shell script quoted form of (POSIX path of (path to resource "stop.sh"))
	continue quit
end quit
