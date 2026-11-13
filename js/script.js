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

let contactDemoForm = document.querySelector("#contactDemoForm");
if (contactDemoForm) {
    let status = document.querySelector("#contactFormStatus");

    contactDemoForm.addEventListener("submit", function(event) {
        event.preventDefault();
        status.hidden = false;
    });

    contactDemoForm.addEventListener("reset", function() {
        status.hidden = true;
    });
}
