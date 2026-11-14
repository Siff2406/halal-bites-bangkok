// Select the filter buttons and restaurant columns.
let filterButtons = document.querySelectorAll(".filter-button");
let restaurantItems = document.querySelectorAll(".restaurant-item");
let filterStatus = document.querySelector("#filterStatus");
let noResults = document.querySelector("#noResults");

// Show the chosen category and hide the rest.
function applyFilter(selectedCategory) {
    let visibleCount = 0;
    let selectedLabel = "";

    filterButtons.forEach(function(button) {
        let isSelected = button.getAttribute("data-filter") === selectedCategory;

        button.classList.toggle("active", isSelected);
        button.setAttribute("aria-pressed", isSelected);

        if (isSelected) {
            selectedLabel = button.textContent.trim();
        }
    });

    // Check each restaurant and hide or show its entire column.
    restaurantItems.forEach(function(restaurant) {
        let restaurantCategory = restaurant.getAttribute("data-category");

        if (selectedCategory === "all" || selectedCategory === restaurantCategory) {
            restaurant.classList.remove("d-none");
            visibleCount++;
        } else {
            restaurant.classList.add("d-none");
        }
    });

    // Tell the visitor how many restaurants are showing.
    if (filterStatus) {
        let countText = visibleCount + (visibleCount === 1 ? " restaurant" : " restaurants");

        if (selectedCategory === "all") {
            filterStatus.textContent = "Showing all " + countText;
        } else {
            filterStatus.textContent = "Showing " + countText + " in " + selectedLabel;
        }
    }

    if (noResults) {
        noResults.classList.toggle("d-none", visibleCount > 0);
    }
}

// Add a click event to each button.
filterButtons.forEach(function(button) {
    button.addEventListener("click", function() {
        let selectedCategory = button.getAttribute("data-filter");

        applyFilter(selectedCategory);

        // Keep the chosen category in the address so the link can be shared.
        let pageUrl = new URL(window.location.href);

        if (selectedCategory === "all") {
            pageUrl.searchParams.delete("category");
        } else {
            pageUrl.searchParams.set("category", selectedCategory);
        }

        // Some browsers block this when the page is opened as a local file.
        try {
            history.replaceState(null, "", pageUrl);
        } catch (error) {
            // The filter still works without the address update.
        }
    });
});

// Open the page with a category already chosen, e.g. restaurants.html?category=thai
if (filterButtons.length > 0) {
    let startCategory = new URLSearchParams(window.location.search).get("category");
    let startButton = document.querySelector('.filter-button[data-filter="' + CSS.escape(startCategory || "all") + '"]');

    applyFilter(startButton ? startButton.getAttribute("data-filter") : "all");
}

let registrationForm = document.querySelector('form[action="/register"]');
if (registrationForm) {
    let password = registrationForm.querySelector("#password");
    let confirmPassword = registrationForm.querySelector("#confirmPassword");

    function validatePasswordMatch() {
        confirmPassword.setCustomValidity(
            confirmPassword.value && password.value !== confirmPassword.value
                ? "Passwords do not match."
                : ""
        );
    }

    password.addEventListener("input", validatePasswordMatch);
    confirmPassword.addEventListener("input", validatePasswordMatch);
}

// Journal form: the star rating only shows once the place is marked as visited.
document.querySelectorAll("[data-journal-form]").forEach(function(form) {
    let statusFields = form.querySelectorAll("[data-journal-status]");
    let ratingFields = form.querySelectorAll("[data-journal-rating]");
    let ratingGroup = form.querySelector("[data-journal-rating-group]");

    function clearRating() {
        ratingFields.forEach(function(field) {
            field.checked = false;
        });
    }

    function syncRating() {
        let visited = form.querySelector("[data-journal-status]:checked").value === "visited";

        ratingGroup.hidden = !visited;
        if (!visited) {
            clearRating();
        }
    }

    statusFields.forEach(function(field) {
        field.addEventListener("change", syncRating);
    });
    form.querySelector("[data-journal-clear-rating]").addEventListener("click", clearRating);
    syncRating();
});

// Forms that delete something ask first.
document.querySelectorAll("form[data-confirm]").forEach(function(form) {
    form.addEventListener("submit", function(event) {
        if (!window.confirm(form.dataset.confirm)) {
            event.preventDefault();
        }
    });
});

// Show or hide what is typed in a password field.
document.querySelectorAll("[data-password-toggle]").forEach(function(button) {
    let field = document.getElementById(button.dataset.passwordToggle);

    button.addEventListener("click", function() {
        let hidden = field.type === "password";

        field.type = hidden ? "text" : "password";
        button.textContent = hidden ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(hidden));
    });
});

// "What should I eat today?" picks one restaurant from the list embedded in the page.
document.querySelectorAll("[data-random-picker]").forEach(function(picker) {
    let choices = JSON.parse(picker.querySelector("[data-random-data]").textContent);
    let scope = picker.querySelector("[data-random-scope]");
    let result = picker.querySelector("[data-random-result]");
    let emptyMessage = picker.querySelector("[data-random-empty]");
    let lastPick = null;

    function part(name) {
        return picker.querySelector("[data-random-" + name + "]");
    }

    picker.querySelector("[data-random-button]").addEventListener("click", function() {
        // The demo on the home page has no status filter, so every choice is in the pool.
        let pool = choices.filter(function(choice) {
            return !scope || !scope.value || choice.status === scope.value;
        });

        emptyMessage.hidden = pool.length > 0;
        result.hidden = pool.length === 0;
        if (pool.length === 0) {
            return;
        }

        // Avoid showing the same place twice in a row when there is another option.
        let pick = pool[Math.floor(Math.random() * pool.length)];
        while (pool.length > 1 && pick === lastPick) {
            pick = pool[Math.floor(Math.random() * pool.length)];
        }
        lastPick = pick;

        // textContent keeps member notes as plain text.
        part("name").textContent = pick.name;
        part("meta").textContent = pick.meta;
        part("image").src = pick.image;
        part("image").alt = "Food at " + pick.name;
        part("status").hidden = !pick.status;
        part("status").textContent = pick.status === "visited" ? "Visited" : "Want to try";
        part("status").className = "saved-status-badge mb-2 " + (pick.status === "visited" ? "is-visited" : "is-want");
        part("order").textContent = pick.mustOrder || "";
        part("order-row").hidden = !pick.mustOrder;
        part("note").textContent = pick.note || "";
        part("note-row").hidden = !pick.note;
        part("link").href = pick.link;
    });
});
