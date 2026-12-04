// Mock schedule page: a two-month jQuery UI datepicker, a location dropdown that loads the
// available dates, a time table, and a Submit button that stays disabled until a time is chosen.
(function () {
  var post = document.getElementById("post_select");
  var available = new Set();
  var loadingFor = null;      // dedupes the extension's native change and jQuery trigger
  var loadingAt = 0;
  var selectedDate = null;

  function iso(y, m, d) {
    return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }

  // Put data-date on the available day links, so the date can be read from the page.
  function fixup() {
    document.querySelectorAll("#datepicker td.db-available a").forEach(function (a) {
      var td = a.closest("td");
      a.setAttribute("data-date", iso(+td.getAttribute("data-year"), +td.getAttribute("data-month") + 1, +a.textContent));
    });
  }

  function setBanner(text) {
    var b = document.getElementById("errorBanner");
    b.textContent = text || "";
    b.style.display = text ? "block" : "none";
  }

  function setNoSlots(on) {
    var holder = document.getElementById("noslotsHolder");
    var existing = document.getElementById("noslots");
    if (on && !existing) {
      var p = document.createElement("p");
      p.id = "noslots";
      p.textContent = "No appointments are available for this location right now.";
      holder.appendChild(p);
    } else if (!on && existing) {
      existing.remove();
    }
  }

  function render() {
    $("#datepicker").datepicker("refresh");
    setTimeout(fixup, 0);
  }

  function resetTimes() {
    $("#times tbody").empty();
    $("#submitbtn").prop("disabled", true).css("opacity", 0.5);
  }

  function onLocation() {
    var v = post.value;
    setBanner("");
    selectedDate = null;
    resetTimes();
    if (!v) {
      available = new Set();
      setNoSlots(false);
      render();
      return;
    }
    // The native change and the jQuery trigger arrive together: one request for both. A deliberate
    // choice of the same location later (a retry) makes a new request.
    if (loadingFor === v && Date.now() - loadingAt < 300) return;
    loadingFor = v;
    loadingAt = Date.now();
    $.getJSON("/api/slots", { post: v })
      .done(function (res) {
        loadingFor = null;
        if (res.error === "1015") {
          setBanner("1015 Rate Limit: too many requests. Try again later.");
          available = new Set();
          $("#datepicker").hide();
          setNoSlots(false);
          return;
        }
        if (res.error === "PSE0501") {
          setBanner("Unable to load appointment available days. Error PSE0501.");
          available = new Set();
          $("#datepicker").hide();
          setNoSlots(false);
          return;
        }
        if (res.error === "session") {
          setBanner("Your session has expired. Please sign in again.");
          available = new Set();
          $("#datepicker").hide();
          setNoSlots(false);
          return;
        }
        if (res.error === "PORTAL_DOWN") {
          setBanner("Portal unavailable.");
          available = new Set();
          $("#datepicker").hide();
          setNoSlots(false);
          return;
        }
        $("#datepicker").show();
        available = new Set(res.dates);
        setNoSlots(res.dates.length === 0);
        render();
      })
      .fail(function () {
        loadingFor = null;
        setBanner("The request failed.");
      });
  }

  function pickDate(day) {
    selectedDate = day;
    $.getJSON("/api/times", { date: day }).done(function (rows) {
      var tbody = $("#times tbody").empty();
      var mdy = day.slice(5, 7) + "/" + day.slice(8, 10) + "/" + day.slice(0, 4);
      rows.forEach(function (r) {
        tbody.append(
          '<tr><td><input type="radio" name="slot" value="' + r.time + '"> ' + mdy + "</td><td>" +
          r.time + "</td><td>" + r.avail + "</td></tr>"
        );
      });
    });
  }

  $(function () {
    $("#datepicker").datepicker({
      numberOfMonths: 2,
      defaultDate: new Date(2027, 2, 1),
      beforeShowDay: function (d) {
        var key = iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
        return available.has(key) ? [true, "db-available", ""] : [false, "", ""];
      },
      onChangeMonthYear: function () { setTimeout(fixup, 0); },
      onSelect: function (text, inst) {
        pickDate(iso(inst.selectedYear, inst.selectedMonth + 1, inst.selectedDay));
      }
    });
    // jQuery handler, like the real page: the extension's native change and its jQuery trigger both reach it.
    $(post).on("change", onLocation);
    $("#times").on("change", "input[name=slot]", function () {
      $("#submitbtn").prop("disabled", false).css("opacity", 1);
    });
  });

  window.onClickSubmit = function () {
    var slot = $("input[name=slot]:checked").val();
    $.post("/api/submit", { date: selectedDate, time: slot }).done(function (res) {
      $("#result").text(res.ok ? "Your appointment is confirmed." : "Error: that slot is no longer available.");
    });
  };
})();


// Human-check overlay (I3 tests): when the mock's challenge is on, the page shows a "Just a moment…"
// title, a fake Cloudflare iframe and a "Verify you are human" checkbox. Nothing is solved for the user.
(function () {
  var overlay = null;
  var originalTitle = document.title;
  function show() {
    if (overlay) return;
    originalTitle = document.title;
    document.title = "Just a moment...";
    overlay = document.createElement("div");
    overlay.id = "cf-overlay";
    overlay.setAttribute("style", "position:fixed;inset:0;background:#fff;z-index:99999;display:flex;align-items:center;justify-content:center;font-family:sans-serif");
    overlay.innerHTML = '<div><h2>Just a moment...</h2>' +
      '<iframe src="about:blank?challenges.cloudflare.com" title="challenge" style="width:1px;height:1px;border:0"></iframe>' +
      '<label><input type="checkbox" id="cf-box"> Verify you are human</label></div>';
    document.body.appendChild(overlay);
    document.getElementById("cf-box").addEventListener("change", function () {
      fetch("/__mock/challenge-click").catch(function () {});
      hide();
    });
  }
  function hide() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.title = originalTitle;
  }
  setInterval(function () {
    fetch("/__mock/challenge").then(function (r) { return r.json(); }).then(function (d) {
      if (d.challenge) show(); else hide();
    }).catch(function () {});
  }, 500);
})();
