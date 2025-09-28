document.addEventListener('DOMContentLoaded', function () {
  var ucStart = document.getElementById('uc_start');
  var ucEnd = document.getElementById('uc_end');
  var ucList = document.getElementById('uc_list');

  if (ucStart && ucEnd && ucList) {
    function update(trigger) {
      if (trigger === 'interval') {
        ucList.value = '';
      }
      if (trigger === 'list') {
        ucStart.value = '';
        ucEnd.value = '';
      }
      var hasInterval = Boolean(ucStart.value || ucEnd.value);
      var hasList = Boolean((ucList.value || '').trim());
      if (hasInterval) {
        ucList.setAttribute('disabled', 'disabled');
        ucStart.removeAttribute('disabled');
        ucEnd.removeAttribute('disabled');
      } else if (hasList) {
        ucList.removeAttribute('disabled');
        ucStart.setAttribute('disabled', 'disabled');
        ucEnd.setAttribute('disabled', 'disabled');
      } else {
        ucList.removeAttribute('disabled');
        ucStart.removeAttribute('disabled');
        ucEnd.removeAttribute('disabled');
      }
    }

    function onIntervalInput() { update('interval'); }
    function onListInput() { update('list'); }

    ['input', 'change', 'keyup'].forEach(function (evt) {
      ucStart.addEventListener(evt, onIntervalInput);
      ucEnd.addEventListener(evt, onIntervalInput);
      ucList.addEventListener(evt, onListInput);
    });

    // Initialize state on load; prefer list if both present
    if ((ucList.value || '').trim()) {
      update('list');
    } else if (ucStart.value || ucEnd.value) {
      update('interval');
    } else {
      update();
    }
  }
});








