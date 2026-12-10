# Runs inside the nginx container (pages.sh starts it): puts a few prerendered pages where the backend
# writes them, asks nginx for them as a robot and as a person, and prints a line for every answer
# that is not the one wanted, then how many it asked for.
robot='Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
person='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

mkdir -p /prerendered/sing /prerendered/de /files/bot
echo 'pages-home'   > /prerendered/index.html
echo 'pages-de'     > /prerendered/de/index.html
echo 'pages-song'   > /prerendered/sing/abc.html
echo 'pages-robots' > /prerendered/robots.txt
# what the image's build puts there, where this is the bare nginx image
[ -f /files/index.html ]       || echo 'the-app'      > /files/index.html
[ -f /files/robots.txt ]       || echo 'image-robots' > /files/robots.txt
[ -f /files/bot/android.html ] || echo 'bot-android'  > /files/bot/android.html

echo "nginx $(nginx -v 2>&1 | sed 's/.*nginx\///')"
# the image sends its access log to the container's output, where the answers go
ln -sf /dev/null /var/log/nginx/access.log
nginx -t 2>&1 | grep -v -E 'syntax is ok|test is successful' >&2
nginx 2>/dev/null || exit 3
sleep 1

asked=0
# ask <who> <path> <status wanted> <text the page must hold, or "-"> [a request header]
ask() {
  ua=$robot; [ "$1" = person ] && ua=$person
  : > /tmp/body
  if [ -n "${5:-}" ]; then
    wget -q -S -T 5 -O /tmp/body --header="User-Agent: $ua" --header="$5" "http://127.0.0.1:80$2" 2> /tmp/head
  else
    wget -q -S -T 5 -O /tmp/body --header="User-Agent: $ua" "http://127.0.0.1:80$2" 2> /tmp/head
  fi
  got=$(sed -n 's/.*HTTP\/[0-9.]* \([0-9][0-9][0-9]\).*/\1/p' /tmp/head | tail -n 1)
  asked=$((asked + 1))
  if [ "$got" != "$3" ]; then
    echo "WRONG: a $1 asking for $2 gets ${got:-no answer}, not $3"
  elif [ "$4" != - ] && ! grep -q "$4" /tmp/body; then
    echo "WRONG: a $1 asking for $2 gets another page than the one holding \"$4\""
  elif [ "$1" = person ] && [ "$4" = - ] && grep -q '^pages-' /tmp/body; then
    echo "WRONG: a person asking for $2 gets the crawler page"
  fi
}

ask robot  /                       200 pages-home
ask robot  /de                     200 pages-de
ask robot  /sing/abc               200 pages-song
ask robot  /robots.txt             200 pages-robots
ask robot  /android                200 -
# a refetch of an unchanged page (the generator leaves its file alone) is a 304
ask robot  /sing/abc               304 - 'If-Modified-Since: Fri, 01 Jan 2100 00:00:00 GMT'
# no such song, no such page: a 404, never the app shell with a 200
ask robot  /sing/nosuchsong        404 -
ask robot  /nosuchpage             404 -
# a language whose home page the backend has not written yet
ask robot  /fr                     404 -
# the folder itself is no public address
ask robot  /prerendered/index.html 404 -
ask person /                       200 -
ask person /de                     200 -
ask person /sing/abc               200 -
ask person /sing/nosuchsong        200 -
ask person /robots.txt             200 pages-robots
# before the backend has written one, the image's own
rm /prerendered/robots.txt
ask robot  /robots.txt             200 -
echo "asked $asked"
