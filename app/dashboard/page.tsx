"use client";
import useUserData from "../hooks/GetUserData"; // user data hook
import { useUser } from "@clerk/nextjs"; // Import both useUser for clerk user management
import "./styles/dashboard-page-styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation"; // Correct import for useRouter
import InfoPopup from "../components/InfoPopup"; // Import InfoPopup component
import { FaInfoCircle, FaStar, FaRegStar } from "react-icons/fa"; // Import icons
import { useAnalyticsTracking } from "../hooks/PostUserAnalytics"; // Import analytics tracking
import { useUserFavorites } from "../hooks/UserFavs"; // Import favorites hook
import Toast from "../components/Toast"; // Import the toast component
import axios, { AxiosResponse } from "axios"; // Import axios for API requests
import RefreshButton from "../components/RefreshButton";
import RedditLink from "../components/RedditLink";
import { useCommonUser } from "../hooks/UserContext"; // Import useCommonUser hook

// Define types for the response
interface GPTAnalysis {
  overview: string;
  market_sentiment: string;
  technical_analysis: string;
  fundamental_analysis: string;
  prediction: string;
  "Confidence Score": string;
}

interface PostData {
  title: string;
  text: string;
  comments: string[];
  link: string;
}

interface StockData {
  symbol: string;
  company_name: string;
  price: string;
  percentage_change: string;
  change: string;
  high: string;
  low: string;
  rsi: string;
  sentiment: number;
  post: PostData;
  GPT_Analysis: GPTAnalysis;
}

interface FlaskResponse {
  last_updated: string;
  response: {
    Top_Stock: StockData | "None";
    Worst_Stock: StockData | "None";
    Rising_Stock: StockData | "None";
  };
}

type GeneralAnalysisRequest = {
  type: "getgeneralanalysis" | "redogeneralanalysis";
};

export default function Dashboard() {
  const { userData, loading } = useUserData(); // get user data
  const { user, isLoaded: clerkLoaded } = useUser(); // Use Clerk hook for user management
  const {
    commonUser,
    loading: contextLoading,
    isUserLoggedIn,
    setCommonUser,
  } = useCommonUser();
  const router = useRouter(); // Access the router for navigation
  const [response, setResponse] = useState<FlaskResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isApiLoading, setIsApiLoading] = useState<boolean>(false);
  const pendingRequests = useRef(0);
  const [isRefreshLoading, setIsRefreshLoading] = useState(false);
  const [progress, setProgress] = useState<number>(0); // Add state for progress
  const [countdown, setCountdown] = useState<string>(""); // Add state for countdown
  const [remainingTime, setRemainingTime] = useState<number>(0); // Add state for processing time remaining
  const { trackGeneralAnalysis, trackRedoGeneralAnalysis } =
    useAnalyticsTracking(); // Analytics tracking hooks
  const {
    favorites,
    addFavorite,
    removeFavorite,
    isFavorite,
    loading: favsLoading,
  } = useUserFavorites(userData?.email);

  // Toast notification state
  const [toast, setToast] = useState<{
    show: boolean;
    message: string;
    type: "success" | "error";
  }>({
    show: false,
    message: "",
    type: "success",
  });

  const closeToast = useCallback(() => {
    setToast((prev) => ({ ...prev, show: false }));
  }, []);

  // Add state for info popups
  const [stockInfoOpen, setStockInfoOpen] = useState(false);
  const [gptInfoOpen, setGptInfoOpen] = useState(false);
  const [stockUpdateInfoOpen, setStockUpdateInfoOpen] = useState(false);
  const [redditanalysisInfoOpen, setRedditAnalysisInfoOpen] = useState(false);

  // Add state to track which posts are expanded
  const [expandedPosts, setExpandedPosts] = useState<{
    top: boolean;
    worst: boolean;
    rising: boolean;
  }>({
    top: false,
    worst: false,
    rising: false,
  });

  // Add functions to scroll to specific sections
  const scrollToSection = (sectionId: string) => {
    setTimeout(() => {
      const section = document.getElementById(sectionId);
      if (section) {
        section.scrollIntoView({ behavior: "smooth" });
      }
    }, 100);
  };

  // Function to calculate time remaining until midnight Eastern Time.
  const calculateTimeUntilMidnightEasternTime = () => {
    const now = new Date();

    const timeZone = "America/New_York";
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });

    const parts = Object.fromEntries(
      formatter
        .formatToParts(now)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, Number(part.value)]),
    );

    const nextMidnightWallTime = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day + 1),
    );
    const nextMidnightYear = nextMidnightWallTime.getUTCFullYear();
    const nextMidnightMonth = nextMidnightWallTime.getUTCMonth() + 1;
    const nextMidnightDay = nextMidnightWallTime.getUTCDate();

    let nextMidnight = nextMidnightWallTime.getTime();
    for (
      let offsetMinutes = -14 * 60;
      offsetMinutes <= 14 * 60;
      offsetMinutes += 15
    ) {
      const candidate =
        nextMidnightWallTime.getTime() - offsetMinutes * 60 * 1000;
      const candidateParts = Object.fromEntries(
        formatter
          .formatToParts(new Date(candidate))
          .filter((part) => part.type !== "literal")
          .map((part) => [part.type, Number(part.value)]),
      );

      if (
        candidateParts.year === nextMidnightYear &&
        candidateParts.month === nextMidnightMonth &&
        candidateParts.day === nextMidnightDay &&
        candidateParts.hour === 0 &&
        candidateParts.minute === 0 &&
        candidateParts.second === 0
      ) {
        nextMidnight = candidate;
        break;
      }
    }

    const remainingSeconds = Math.max(
      0,
      Math.floor((nextMidnight - now.getTime()) / 1000),
    );
    const hours = Math.floor(remainingSeconds / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;

    // Format as HH:MM:SS
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // time since last update
  const parseLastUpdateTime = (lastUpdateTime: string) => {
    // Parse the last update time string
    const [date, time, zone] = lastUpdateTime.split(" ");
    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute, second] = time.split(":").map(Number);

    // Create a Date object in the EST timezone
    const estDate = new Date(
      Date.UTC(year, month - 1, day, hour, minute, second),
    );

    // Convert to the user's local time
    return estDate;
  };

  const calculateElapsedTime = (lastUpdateTime: Date) => {
    const now = new Date();
    const elapsed = now.getTime() - lastUpdateTime.getTime();

    const hours = Math.floor(elapsed / (1000 * 60 * 60));
    const minutes = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((elapsed % (1000 * 60)) / 1000);

    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // counter
  const [elapsedTime, setElapsedTime] = useState<string>("");

  useEffect(() => {
    if (response && response.last_updated) {
      const lastUpdateTime = parseLastUpdateTime(response.last_updated);
      setElapsedTime(calculateElapsedTime(lastUpdateTime));

      const timer = setInterval(() => {
        setElapsedTime(calculateElapsedTime(lastUpdateTime));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [response]);

  // Update countdown timer every second
  useEffect(() => {
    setCountdown(calculateTimeUntilMidnightEasternTime());
    const timer = setInterval(() => {
      setCountdown(calculateTimeUntilMidnightEasternTime());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isApiLoading) return;

    const countdownInterval = setInterval(() => {
      setRemainingTime((previous) => Math.max(previous - 1, 1));
    }, 1000);
    const progressInterval = setInterval(
      () => {
        setProgress((previous) =>
          Math.min(previous + (isRefreshLoading ? 1 : 18), 95),
        );
      },
      isRefreshLoading ? 3000 : 1000,
    );

    return () => {
      clearInterval(countdownInterval);
      clearInterval(progressInterval);
    };
  }, [isApiLoading, isRefreshLoading]);

  // Handle refresh button click
  const handleRefresh = () => {
    // no log in no refresh :(
    if (!isUserLoggedIn || (commonUser && commonUser.isGuest)) {
      // Show toast notification for login requirement
      setToast({
        show: true,
        message: "Please log in to refresh stock data",
        type: "error",
      });
      return;
    }
    handel_flask_call({ type: "redogeneralanalysis" });
  };

  const handel_flask_call = async (request: GeneralAnalysisRequest) => {
    console.log("Sending data to flask");
    if (pendingRequests.current === 0) {
      const isRefresh = request.type === "redogeneralanalysis";
      setIsApiLoading(true);
      setIsRefreshLoading(isRefresh);
      setApiError(null);
      setProgress(10);
      setRemainingTime(isRefresh ? 180 : 5);
    }
    pendingRequests.current += 1;

    try {
      const response: AxiosResponse<FlaskResponse> = await axios.get(
        "/api/get-stock-data",
        { params: { request: JSON.stringify(request) } },
      );
      console.log("Response from Flask");
      console.log(response.data);
      setResponse(response.data as FlaskResponse);

      // Only track analytics if request is successful
      if (isUserLoggedIn && userData) {
        if (request.type === "getgeneralanalysis") {
          console.log("Tracking general analysis");
          await trackGeneralAnalysis(userData.email);
        } else if (request.type === "redogeneralanalysis") {
          console.log("Tracking redo general analysis");
          await trackRedoGeneralAnalysis(userData.email);
        }
      }

      if (!response.data) {
        console.error("Error fetching data from Flask response is null");
        setApiError("Failed to load data. Please try again later.");
      }
    } catch (error) {
      console.error("Error fetching data from Flask:", error);
      setApiError("Failed to load data. Please try again later.");
    } finally {
      pendingRequests.current -= 1;
      if (pendingRequests.current === 0) {
        setIsApiLoading(false);
      }
    }
  };

  // Function to toggle expanded state of posts
  const togglePostExpand = (type: "top" | "worst" | "rising") => {
    setExpandedPosts((prev) => {
      const newState = {
        ...prev,
        [type]: !prev[type],
      };

      // If we're collapsing the post, scroll back to its section
      if (prev[type] && !newState[type]) {
        setTimeout(() => {
          const section = document.getElementById(`${type}-stock-post`);
          if (section) {
            section.scrollIntoView({ behavior: "smooth" });
          }
        }, 100); // Small delay to ensure state is updated
      }

      return newState;
    });
  };

  // Function to truncate text
  const truncateText = (text: string, maxWords: number = 50) => {
    if (!text) return "";
    const words = text.split(" ");
    if (words.length <= maxWords) return text;
    return words.slice(0, maxWords).join(" ") + "...";
  };

  // Function to render post content
  const renderPostContent = (
    post: PostData,
    isExpanded: boolean,
    type: "top" | "worst" | "rising",
  ) => {
    if (!post || !post.title) {
      return <p className="italic">No post data available</p>;
    }

    return (
      <div className="overflow-hidden break-words text-black">
        <h5 className="mb-2 font-bold">{post.title}</h5>

        {isExpanded ? (
          <>
            <p className="mb-4 italic">{post.text}</p>

            {post.comments && post.comments.length > 0 && (
              <div className="mt-4 border-t border-gray-300 pt-3">
                <h6 className="mb-2 font-bold">Top Comments:</h6>
                <ul className="space-y-3">
                  {post.comments.map((comment, index) => (
                    <li key={index} className="border-l-2 border-gray-300 pl-3">
                      {comment}
                    </li>
                  ))}
                  <RedditLink link={post.link} />
                </ul>
              </div>
            )}
          </>
        ) : (
          <p className="italic">{truncateText(post.text)}</p>
        )}

        {((post.text && post.text.split(" ").length > 50) ||
          (post.comments && post.comments.length > 0)) && (
          <button
            onClick={() => togglePostExpand(type)}
            className="mt-2 text-sm font-semibold text-blue-800 hover:underline"
          >
            {isExpanded ? "Show Less" : "Read More"}
          </button>
        )}
      </div>
    );
  };

  // once user make the call
  useEffect(() => {
    if (isUserLoggedIn) {
      handel_flask_call({ type: "getgeneralanalysis" });
    }
  }, [isUserLoggedIn, userData]); // Added user dependency to ensure it's available before making the call

  // If user is not logged in, show a message and redirect after 1 second
  useEffect(() => {
    if (!isUserLoggedIn && !contextLoading && !loading) {
      const timer = setTimeout(() => {
        router.push("/login");
      }, 1500);
      return () => clearInterval(timer);
    }
  }, [isUserLoggedIn, contextLoading, loading, router]);

  // Auto login as guest if Clerk auth fails
  useEffect(() => {
    // Only execute if Clerk is loaded and the user isn't logged in yet
    if (clerkLoaded && !user && !isUserLoggedIn && !contextLoading) {
      const handleGuestLogin = async () => {
        try {
          // Call the API endpoint for guest login
          const response = await fetch("/api/guest-login", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
          });

          const data = await response.json();

          if (response.ok) {
            // Set the common user context
            setCommonUser({
              firstName: "Guest",
              lastName: "User",
              email: data.email,
              isGuest: true,
              imageUrl: null,
            });

            // Show toast notification for guest login
            setToast({
              show: true,
              message: "Logged in as Guest User",
              type: "success",
            });
          }
        } catch (error) {
          console.error("Error during automatic guest login:", error);
        }
      };

      handleGuestLogin();
    } else if (clerkLoaded && user && !contextLoading) {
      // Show toast when user is logged in with Clerk account
      setToast({
        show: true,
        message: `Logged in as ${user.firstName || ""} ${user.lastName || ""}`,
        type: "success",
      });
    }
  }, [clerkLoaded, user, isUserLoggedIn, contextLoading, setCommonUser]);

  if (!isUserLoggedIn && !contextLoading && !loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-black">
        <h1 className="text-customColor2">
          Please log in to view this page. Redirecting you to the login page...
        </h1>
      </div>
    );
  }
  // Show loading screen while user data is loading
  if (loading || !userData) {
    return (
      <div className="flex h-screen items-center justify-center bg-black">
        {/* Spinner */}
        <div className="spinner m-8">
          <div></div>
          <div></div>
          <div></div>
          <div></div>
          <div></div>
          <div></div>
        </div>
        <h1 className="text-customColor2">Loading...</h1>
      </div>
    );
  }

  // Show loading screen while API data is loading
  if (isApiLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-black">
        {/* Spinner */}
        <div className="spinner m-8">
          <div></div>
          <div></div>
          <div></div>
          <div></div>
          <div></div>
          <div></div>
        </div>
        <h1 className="text-customColor2">Loading market data...</h1>
        <h1 className="text-customColor2">Please stay on this page.</h1>
        <div className="mt-4 h-1 min-w-[300px] bg-customColor5">
          <div
            className="h-full bg-customColor4 transition-all duration-500"
            style={{ width: `${progress}%` }}
          ></div>
        </div>
        {remainingTime > 0 && (
          <p className="mt-2 text-sm text-gray-300">
            Estimated time:{" "}
            {remainingTime === 1
              ? "about 1 second or longer"
              : `${remainingTime} seconds remaining`}
          </p>
        )}
      </div>
    );
  }

  // Show error screen if an error occurred
  if (userData.message.startsWith("Error")) {
    console.log("user:", userData);
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-black">
        {/* Error message Error, then error then recommendation */}
        <h1 className="text-4xl font-semibold text-red-600">Error</h1>
        {/* error message */}
        <p className="mt-4 text-lg text-customColor2">{userData.message}</p>
        {/* recommendation */}
        <p className="mt-4 text-lg text-gray-300">
          Please try refreshing the page or trying again later. If the problem
          persists, please contact us using the contact info at the bottom of
          the page.
        </p>
      </div>
    );
  }

  // Show API error if there was an error fetching data from Flask
  if (apiError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-black">
        <h1 className="text-4xl font-semibold text-red-600">API Error</h1>
        <p className="mt-4 text-lg text-customColor2">{apiError}</p>
        <button
          onClick={() => handel_flask_call({ type: "getgeneralanalysis" })}
          className="mt-6 rounded-lg bg-customColor2 px-6 py-2 text-black transition hover:bg-opacity-90"
        >
          Try Again
        </button>
      </div>
    );
  }

  // Handle favorite toggle for a stock
  const handleFavoriteToggle = async (stock: StockData) => {
    try {
      // no login no fav :(
      if (!isUserLoggedIn || (commonUser && commonUser.isGuest)) {
        // Show toast suggesting user to log in
        setToast({
          show: true,
          message: `Please log in to add favorites`,
          type: "error",
        });

        return;
      }
      if (isFavorite(stock.symbol)) {
        await removeFavorite(stock.symbol);
        // Show success toast for removing favorite
        setToast({
          show: true,
          message: `${stock.symbol} removed from favorites`,
          type: "success",
        });
      } else {
        await addFavorite(stock.symbol, stock.company_name);
        // Show success toast for adding favorite
        setToast({
          show: true,
          message: `${stock.symbol} added to favorites`,
          type: "success",
        });
      }
    } catch (error) {
      console.error("Error toggling favorite:", error);
      // Show error toast
      setToast({
        show: true,
        message: `Failed to update favorites for ${stock.symbol}`,
        type: "error",
      });
    }
  };

  return (
    // bg div
    <div className="flex min-h-screen flex-col items-center bg-reddish p-6">
      {/* Toast notification */}
      {toast.show && (
        <Toast message={toast.message} type={toast.type} onClose={closeToast} />
      )}

      {/* welcome message to my 2 person userbase */}
      <div className="dashcont mx-auto mb-10 w-full max-w-4xl rounded-lg border-2 border-black bg-customColor4 p-12 text-center text-black shadow-md">
        <h1 className="dashtext text-6xl font-semibold">Dashboard</h1>
        <p className="welcome-msg mt-4 text-xl text-gray-600">
          Welcome, {userData.firstName} {userData.lastName}!
        </p>
      </div>

      {!response ? (
        <div className="flex min-h-[300px] w-full max-w-6xl flex-col items-center justify-center rounded-lg bg-black bg-opacity-70 p-8">
          <h2 className="mb-6 text-center text-3xl font-bold text-customColor2">
            Loading Stock Data...
          </h2>
          <p className="text-center text-lg text-customColor5">
            Please wait while we fetch the latest stock information from Reddit.
          </p>
          <div className="spinner mt-8">
            <div></div>
            <div></div>
            <div></div>
            <div></div>
            <div></div>
            <div></div>
          </div>
        </div>
      ) : (
        <div className="mb-10 mt-8 w-full max-w-6xl">
          <h2 className="relative mb-6 text-center text-7xl font-bold text-customColor2">
            Reddit's Stock's of the Day
            <button
              onClick={() => setRedditAnalysisInfoOpen(true)}
              className="absolute -top-2 right-[calc(6%)] text-customColor2 hover:text-gray-300"
            >
              <FaInfoCircle size={18} />
            </button>
          </h2>

          {/* Quick Navigation Buttons */}
          <div className="mb-6 flex justify-center space-x-4">
            <button
              onClick={() => scrollToSection("top-stock")}
              className="rounded-lg bg-customColor2 px-8 py-2 font-bold text-black shadow-md transition hover:bg-opacity-80"
            >
              Top Stock
            </button>
            <button
              onClick={() => scrollToSection("worst-stock")}
              className="rounded-lg bg-customColor2 px-6 py-2 font-bold text-black shadow-md transition hover:bg-opacity-80"
            >
              Worst Stock
            </button>
            <button
              onClick={() => scrollToSection("rising-stock")}
              className="rounded-lg bg-customColor2 px-6 py-2 font-bold text-black shadow-md transition hover:bg-opacity-80"
            >
              Rising Stock
            </button>
          </div>

          {/* Refresh and Countdown Section */}
          <div className="mb-10 flex flex-col items-center justify-center space-y-4 sm:flex-row sm:space-x-6 sm:space-y-0">
            <div className="mb-7 mt-7 flex flex-col items-center">
              <RefreshButton onClick={handleRefresh}></RefreshButton>
            </div>
            <div className="time-tracker flex items-center rounded-lg bg-customColor2 px-6 py-3">
              <button
                onClick={() => setStockUpdateInfoOpen(true)}
                className="time-info-button mr-3 text-customColor6 hover:text-gray-600"
              >
                <FaInfoCircle size={18} />
              </button>
              <div className="mr-4 font-medium text-black">
                Stocks update in:
              </div>
              <div className="font-mono font-bold text-reddish">
                {countdown}
              </div>
              <div className="ml-4 mr-4 font-medium text-black">
                Time Since Last Update:
              </div>
              <div className="font-mono font-bold text-reddish">
                {elapsedTime}
              </div>
            </div>
          </div>

          {/* Stock Info Section */}
          <p
            id="top-stock"
            className="mb-6 mt-16 text-center text-5xl font-bold text-customColor2"
          >
            Top Stock
          </p>
          {response.response["Top_Stock"] === "None" ? (
            <div className="rounded-lg bg-customColor2 p-8 text-center shadow-lg">
              <h3 className="text-3xl font-bold text-black">
                Top Stock Not Found!
              </h3>
              <p className="mt-3 text-lg text-gray-600">
                No data available for this category.
              </p>
            </div>
          ) : (
            <>
              <div className="relative rounded-t-lg bg-customColor2 p-8 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-black transition-colors hover:text-gray-600"
                  onClick={() => setStockInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                {/* Add favorite button */}
                <button
                  className="absolute left-2 top-2 text-yellow-500 transition-colors hover:text-yellow-300"
                  onClick={() =>
                    handleFavoriteToggle(
                      response.response["Top_Stock"] as StockData,
                    )
                  }
                  disabled={favsLoading}
                >
                  {isFavorite(response.response["Top_Stock"].symbol) ? (
                    <FaStar size={24} />
                  ) : (
                    <FaRegStar size={24} />
                  )}
                </button>

                <div className="flex items-center justify-between border-b border-gray-300 pb-4">
                  <div className="flex items-center">
                    <div className="mr-3 flex items-center justify-center rounded-full bg-black p-2">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-6 w-6 text-customColor2"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                        />
                      </svg>
                    </div>
                    <h3 className="text-3xl font-bold text-black">
                      {response.response["Top_Stock"].symbol}{" "}
                      <span className="text-grey-600 text-xl font-normal">
                        ({response.response["Top_Stock"].company_name})
                      </span>
                    </h3>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold text-black">
                      ${response.response["Top_Stock"].price}
                    </p>
                    <div className="mt-1 flex items-center justify-end space-x-2">
                      {Number(
                        response.response["Top_Stock"].percentage_change,
                      ) >= 0 ? (
                        <span className="flex items-center text-green-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M5 15l7-7 7 7"
                            />
                          </svg>
                          <span className="font-medium">
                            {response.response["Top_Stock"].percentage_change}%
                          </span>
                        </span>
                      ) : (
                        <span className="flex items-center text-red-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 9l-7 7-7-7"
                            />
                          </svg>
                          <span className="font-medium">
                            {response.response["Top_Stock"].percentage_change}%
                          </span>
                        </span>
                      )}
                      <span className="text-gray-600">
                        (${response.response["Top_Stock"].change})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-3 gap-6 text-center">
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">High</p>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Top_Stock"].high}
                    </p>
                  </div>
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">Low</p>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Top_Stock"].low}
                    </p>
                  </div>
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">RSI</p>
                    <div className="rsi-box items-center text-xl font-semibold text-black">
                      {Number(response.response["Top_Stock"].rsi) === 0 ? (
                        <span className="text-gray-400">Not Available</span>
                      ) : (
                        <>
                          {response.response["Top_Stock"].rsi}
                          {Number(response.response["Top_Stock"].rsi) > 70 && (
                            <div className="rsi-tip ml-1 text-sm text-red-500">
                              (Overbought)
                            </div>
                          )}
                          {Number(response.response["Top_Stock"].rsi) < 30 && (
                            <div className="rsi-tip ml-1 text-sm text-green-500">
                              (Oversold)
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sentiment Section */}
                <div className="mt-6 rounded-lg border border-gray-300 p-4">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Sentiment Analysis
                  </h4>
                  <div
                    className={`inline-block rounded-full px-4 py-1 text-lg font-medium ${
                      response.response["Top_Stock"].sentiment > 3
                        ? "bg-green-100 text-green-800"
                        : response.response["Top_Stock"].sentiment >= 0
                          ? "bg-yellow-100 text-yellow-800"
                          : "bg-red-100 text-red-800"
                    }`}
                  >
                    {response.response["Top_Stock"].sentiment > 3
                      ? "Positive"
                      : response.response["Top_Stock"].sentiment >= 0
                        ? "Neutral"
                        : "Negative"}
                    ({response.response["Top_Stock"].sentiment * 10}%)
                  </div>
                </div>

                {/* Reddit Post */}
                <div className="mt-6" id="top-stock-post">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Post from Reddit:
                  </h4>
                  <div className="rounded-lg bg-customColor4 bg-opacity-20 p-4">
                    {renderPostContent(
                      response.response["Top_Stock"].post,
                      expandedPosts.top,
                      "top",
                    )}
                  </div>
                </div>
              </div>

              {/* GPT Analysis Section */}
              <div className="relative rounded-b-lg bg-customColor6 p-8 text-customColor2 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-customColor2 transition-colors hover:text-gray-300"
                  onClick={() => setGptInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                <div className="mb-4 flex items-center border-b border-customColor2 pt-2">
                  <div className="mb-2 mr-3 flex items-center justify-center rounded-full bg-customColor2 p-2">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6 text-customColor6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <h3 className="mb-2 text-2xl font-bold">AI Analysis</h3>
                </div>

                <div className="space-y-4 text-customColor2">
                  <div>
                    <h4 className="text-xl font-semibold">Overview</h4>
                    <p className="mt-1">
                      {response.response["Top_Stock"].GPT_Analysis.overview}
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Market Sentiment</h4>
                    <p className="mt-1">
                      {
                        response.response["Top_Stock"].GPT_Analysis
                          .market_sentiment
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Technical Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Top_Stock"].GPT_Analysis
                          .technical_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Fundamental Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Top_Stock"].GPT_Analysis
                          .fundamental_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Prediction</h4>
                    <p className="mt-1">
                      {response.response["Top_Stock"].GPT_Analysis.prediction}
                    </p>
                  </div>

                  <div className="mt-6 border-t border-customColor2 pt-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xl font-bold">Confidence Score</h4>
                      <div
                        className={`rounded-full px-4 py-1 text-lg font-bold ${
                          Number(
                            response.response["Top_Stock"].GPT_Analysis[
                              "Confidence Score"
                            ],
                          ) < 30
                            ? "bg-red-700 text-customColor2"
                            : Number(
                                  response.response["Top_Stock"].GPT_Analysis[
                                    "Confidence Score"
                                  ],
                                ) < 70
                              ? "bg-yellow-700 text-customColor2"
                              : "bg-green-700 text-customColor2"
                        }`}
                      >
                        {
                          response.response["Top_Stock"].GPT_Analysis[
                            "Confidence Score"
                          ]
                        }
                        %
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Stock Info Section for worst stock */}
          <p
            id="worst-stock"
            className="mb-6 mt-20 text-center text-5xl font-bold text-customColor2"
          >
            Worst Stock
          </p>
          {response.response["Worst_Stock"] === "None" ? (
            <div className="rounded-lg bg-customColor2 p-8 text-center shadow-lg">
              <h3 className="text-3xl font-bold text-black">
                Worst Stock Not Found!
              </h3>
              <p className="mt-3 text-lg text-gray-600">
                No data available for this category.
              </p>
            </div>
          ) : (
            <>
              <div className="relative rounded-t-lg bg-customColor2 p-8 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-black transition-colors hover:text-gray-600"
                  onClick={() => setStockInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                {/* Add favorite button */}
                <button
                  className="absolute left-2 top-2 text-yellow-500 transition-colors hover:text-yellow-300"
                  onClick={() =>
                    handleFavoriteToggle(
                      response.response["Worst_Stock"] as StockData,
                    )
                  }
                  disabled={favsLoading}
                >
                  {isFavorite(response.response["Worst_Stock"].symbol) ? (
                    <FaStar size={24} />
                  ) : (
                    <FaRegStar size={24} />
                  )}
                </button>

                <div className="flex items-center justify-between border-b border-gray-300 pb-4">
                  <div className="flex items-center">
                    <div className="mr-3 flex items-center justify-center rounded-full bg-black p-2">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-6 w-6 text-customColor2"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                        />
                      </svg>
                    </div>
                    <h3 className="text-3xl font-bold text-black">
                      {response.response["Worst_Stock"].symbol}{" "}
                      <span className="text-grey-600 text-xl font-normal">
                        ({response.response["Worst_Stock"].company_name})
                      </span>
                    </h3>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold text-black">
                      ${response.response["Worst_Stock"].price}
                    </p>
                    <div className="mt-1 flex items-center justify-end space-x-2">
                      {Number(
                        response.response["Worst_Stock"].percentage_change,
                      ) >= 0 ? (
                        <span className="flex items-center text-green-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M5 15l7-7 7 7"
                            />
                          </svg>
                          <span className="font-medium">
                            {response.response["Worst_Stock"].percentage_change}
                            %
                          </span>
                        </span>
                      ) : (
                        <span className="flex items-center text-red-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 9l-7 7-7-7"
                            />
                          </svg>
                          <span className="font-medium">
                            {response.response["Worst_Stock"].percentage_change}
                            %
                          </span>
                        </span>
                      )}
                      <span className="text-gray-600">
                        (${response.response["Worst_Stock"].change})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-3 gap-6 text-center">
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <div className="text-sm text-gray-600">
                      <span>High</span>
                    </div>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Worst_Stock"].high}
                    </p>
                  </div>
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">Low</p>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Worst_Stock"].low}
                    </p>
                  </div>
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">RSI</p>
                    <div className="rsi-box items-center text-xl font-semibold text-black">
                      {Number(response.response["Worst_Stock"].rsi) === 0 ? (
                        <span className="text-gray-400">Not Available</span>
                      ) : (
                        <>
                          {response.response["Worst_Stock"].rsi}
                          {Number(response.response["Worst_Stock"].rsi) >
                            70 && (
                            <div className="rsi-tip ml-1 text-sm text-red-500">
                              (Overbought)
                            </div>
                          )}
                          {Number(response.response["Worst_Stock"].rsi) <
                            30 && (
                            <div className="rsi-tip ml-1 text-sm text-green-500">
                              (Oversold)
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sentiment Section */}
                <div className="mt-6 rounded-lg border border-gray-200 p-4">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Sentiment Analysis
                  </h4>
                  <div
                    className={`inline-block rounded-full px-4 py-1 text-lg font-medium ${
                      response.response["Worst_Stock"].sentiment > 3
                        ? "bg-green-100 text-green-800"
                        : response.response["Worst_Stock"].sentiment >= 0
                          ? "bg-yellow-100 text-yellow-800"
                          : "bg-red-100 text-red-800"
                    }`}
                  >
                    {response.response["Worst_Stock"].sentiment > 3
                      ? "Positive"
                      : response.response["Worst_Stock"].sentiment >= 0
                        ? "Neutral"
                        : "Negative"}
                    ({response.response["Worst_Stock"].sentiment * 10}%)
                  </div>
                </div>

                {/* Reddit Post */}
                <div className="mt-6" id="worst-stock-post">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Post from Reddit:
                  </h4>
                  <div className="rounded-lg bg-customColor4 bg-opacity-20 p-4">
                    {renderPostContent(
                      response.response["Worst_Stock"].post,
                      expandedPosts.worst,
                      "worst",
                    )}
                  </div>
                </div>
              </div>

              {/* GPT Analysis Section */}
              <div className="relative rounded-b-lg bg-customColor6 p-8 text-customColor2 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-customColor2 transition-colors hover:text-gray-300"
                  onClick={() => setGptInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                <div className="mb-4 flex items-center border-b border-customColor2 pt-2">
                  <div className="mb-2 mr-3 flex items-center justify-center rounded-full bg-customColor2 p-2">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6 text-customColor6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <h3 className="mb-2 text-2xl font-bold">AI Analysis</h3>
                </div>

                <div className="space-y-4 text-customColor2">
                  <div>
                    <h4 className="text-xl font-semibold">Overview</h4>
                    <p className="mt-1">
                      {response.response["Worst_Stock"].GPT_Analysis.overview}
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Market Sentiment</h4>
                    <p className="mt-1">
                      {
                        response.response["Worst_Stock"].GPT_Analysis
                          .market_sentiment
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Technical Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Worst_Stock"].GPT_Analysis
                          .technical_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Fundamental Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Worst_Stock"].GPT_Analysis
                          .fundamental_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Prediction</h4>
                    <p className="mt-1">
                      {response.response["Worst_Stock"].GPT_Analysis.prediction}
                    </p>
                  </div>

                  <div className="mt-6 border-t border-customColor2 pt-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xl font-bold">Confidence Score</h4>
                      <div
                        className={`rounded-full px-4 py-1 text-lg font-bold ${
                          Number(
                            response.response["Worst_Stock"].GPT_Analysis[
                              "Confidence Score"
                            ],
                          ) < 30
                            ? "bg-red-700 text-customColor2"
                            : Number(
                                  response.response["Worst_Stock"].GPT_Analysis[
                                    "Confidence Score"
                                  ],
                                ) <= 70
                              ? "bg-yellow-700 text-customColor2"
                              : "bg-green-700 text-customColor2"
                        }`}
                      >
                        {
                          response.response["Worst_Stock"].GPT_Analysis[
                            "Confidence Score"
                          ]
                        }
                        %
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ! Stock Info Section for rising stock */}
          <p
            id="rising-stock"
            className="mb-6 mt-20 text-center text-5xl font-bold text-customColor2"
          >
            Rising Stock
          </p>
          {response.response["Rising_Stock"] === "None" ? (
            <div className="rounded-lg bg-customColor2 p-8 text-center shadow-lg">
              <h3 className="text-3xl font-bold text-black">
                Rising Stock Not Found!
              </h3>
              <p className="mt-3 text-lg text-gray-600">
                No data available for this category.
              </p>
            </div>
          ) : (
            <>
              <div className="relative rounded-t-lg bg-customColor2 p-8 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-black transition-colors hover:text-gray-600"
                  onClick={() => setStockInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                {/* Add favorite button */}
                <button
                  className="absolute left-2 top-2 text-yellow-500 transition-colors hover:text-yellow-300"
                  onClick={() =>
                    handleFavoriteToggle(
                      response.response["Rising_Stock"] as StockData,
                    )
                  }
                  disabled={favsLoading}
                >
                  {isFavorite(response.response["Rising_Stock"].symbol) ? (
                    <FaStar size={24} />
                  ) : (
                    <FaRegStar size={24} />
                  )}
                </button>

                <div className="flex items-center justify-between border-b border-gray-300 pb-4">
                  <div className="flex items-center">
                    <div className="mr-3 flex items-center justify-center rounded-full bg-black p-2">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-6 w-6 text-customColor2"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                        />
                      </svg>
                    </div>
                    <h3 className="text-3xl font-bold text-black">
                      {response.response["Rising_Stock"].symbol}{" "}
                      <span className="text-grey-600 text-xl font-normal">
                        ({response.response["Rising_Stock"].company_name})
                      </span>
                    </h3>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold text-black">
                      ${response.response["Rising_Stock"].price}
                    </p>
                    <div className="mt-1 flex items-center justify-end space-x-2">
                      {Number(
                        response.response["Rising_Stock"].percentage_change,
                      ) >= 0 ? (
                        <span className="flex items-center text-green-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M5 15l7-7 7 7"
                            />
                          </svg>
                          <span className="font-medium">
                            {
                              response.response["Rising_Stock"]
                                .percentage_change
                            }
                            %
                          </span>
                        </span>
                      ) : (
                        <span className="flex items-center text-red-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 9l-7 7-7-7"
                            />
                          </svg>
                          <span className="font-medium">
                            {
                              response.response["Rising_Stock"]
                                .percentage_change
                            }
                            %
                          </span>
                        </span>
                      )}
                      <span className="text-gray-600">
                        (${response.response["Rising_Stock"].change})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-3 gap-6 text-center">
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">High</p>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Rising_Stock"].high}
                    </p>
                  </div>
                  <div className="rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">Low</p>
                    <p className="text-xl font-semibold text-black">
                      ${response.response["Rising_Stock"].low}
                    </p>
                  </div>
                  <div className="flex flex-col items-center rounded-lg bg-customColor4 bg-opacity-30 p-3">
                    <p className="text-sm text-gray-600">RSI</p>
                    <div className="rsi-box items-center text-xl font-semibold text-black">
                      {Number(response.response["Rising_Stock"].rsi) === 0 ? (
                        <span className="text-gray-400">Not Available</span>
                      ) : (
                        <>
                          {response.response["Rising_Stock"].rsi}
                          {Number(response.response["Rising_Stock"].rsi) >
                            70 && (
                            <div className="rsi-tip ml-1 text-sm text-red-500">
                              (Overbought)
                            </div>
                          )}
                          {Number(response.response["Rising_Stock"].rsi) <
                            30 && (
                            <div className="rsi-tip ml-1 text-sm text-green-500">
                              (Oversold)
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sentiment Section */}
                <div className="mt-6 rounded-lg border border-gray-200 p-4">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Sentiment Analysis
                  </h4>
                  <div
                    className={`inline-block rounded-full px-4 py-1 text-lg font-medium ${
                      response.response["Rising_Stock"].sentiment > 3
                        ? "bg-green-100 text-green-800"
                        : response.response["Rising_Stock"].sentiment >= 0
                          ? "bg-yellow-100 text-yellow-800"
                          : "bg-red-100 text-red-800"
                    }`}
                  >
                    {response.response["Rising_Stock"].sentiment > 3
                      ? "Positive"
                      : response.response["Rising_Stock"].sentiment >= 0
                        ? "Neutral"
                        : "Negative"}
                    ({response.response["Rising_Stock"].sentiment * 10}%)
                  </div>
                </div>

                {/* Reddit Post */}
                <div className="mt-6" id="rising-stock-post">
                  <h4 className="mb-2 text-lg font-semibold text-black">
                    Post from Reddit:
                  </h4>
                  <div className="rounded-lg bg-customColor4 bg-opacity-20 p-4">
                    {renderPostContent(
                      response.response["Rising_Stock"].post,
                      expandedPosts.rising,
                      "rising",
                    )}
                  </div>
                </div>
              </div>

              {/* GPT Analysis Section */}
              <div className="relative rounded-b-lg bg-customColor6 p-8 text-customColor2 shadow-lg">
                <button
                  className="absolute right-2 top-2 text-customColor2 transition-colors hover:text-gray-300"
                  onClick={() => setGptInfoOpen(true)}
                >
                  <FaInfoCircle size={18} />
                </button>

                <div className="mb-4 flex items-center border-b border-customColor2 pt-2">
                  <div className="mb-2 mr-3 flex items-center justify-center rounded-full bg-customColor2 p-2">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6 text-customColor6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <h3 className="mb-2 text-2xl font-bold">AI Analysis</h3>
                </div>

                <div className="space-y-4 text-customColor2">
                  <div>
                    <h4 className="text-xl font-semibold">Overview</h4>
                    <p className="mt-1">
                      {response.response["Rising_Stock"].GPT_Analysis.overview}
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Market Sentiment</h4>
                    <p className="mt-1">
                      {
                        response.response["Rising_Stock"].GPT_Analysis
                          .market_sentiment
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Technical Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Rising_Stock"].GPT_Analysis
                          .technical_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">
                      Fundamental Analysis
                    </h4>
                    <p className="mt-1">
                      {
                        response.response["Rising_Stock"].GPT_Analysis
                          .fundamental_analysis
                      }
                    </p>
                  </div>

                  <div>
                    <h4 className="text-xl font-semibold">Prediction</h4>
                    <p className="mt-1">
                      {
                        response.response["Rising_Stock"].GPT_Analysis
                          .prediction
                      }
                    </p>
                  </div>

                  <div className="mt-6 border-t border-customColor2 pt-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xl font-bold">Confidence Score</h4>
                      <div
                        className={`rounded-full px-4 py-1 text-lg font-bold ${
                          Number(
                            response.response["Rising_Stock"].GPT_Analysis[
                              "Confidence Score"
                            ],
                          ) < 30
                            ? "bg-red-700 text-customColor2"
                            : Number(
                                  response.response["Rising_Stock"]
                                    .GPT_Analysis["Confidence Score"],
                                ) <= 70
                              ? "bg-yellow-700 text-customColor2"
                              : "bg-green-700 text-customColor2"
                        }`}
                      >
                        {
                          response.response["Rising_Stock"].GPT_Analysis[
                            "Confidence Score"
                          ]
                        }
                        %
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Stock Info Popup */}
          <InfoPopup
            isOpen={stockInfoOpen}
            onClose={() => setStockInfoOpen(false)}
            title="Stock Information"
          >
            <div>
              <div>
                <h4 className="pt-2 font-bold">Price</h4>
                <p>The current trading price of the stock.</p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Change</h4>
                <p>
                  The dollar amount change in price from the previous day's
                  close.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Percentage Change</h4>
                <p>
                  The percentage change in price from the previous day's close.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">High</h4>
                <p>
                  The highest price the stock reached during the current trading
                  day.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Low</h4>
                <p>
                  The lowest price the stock reached during the current trading
                  day.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">
                  RSI (Relative Strength Index)
                </h4>
                <p>
                  A momentum indicator that measures the magnitude of recent
                  price changes to evaluate overbought or oversold conditions:
                </p>
                <ul className="ml-5 mt-1 list-disc">
                  <li>
                    Above 70: Potentially overbought (may indicate a coming
                    price decrease)
                  </li>
                  <li>
                    Below 30: Potentially oversold (may indicate a coming price
                    increase)
                  </li>
                  <li>Between 30-70: Neutral territory</li>
                </ul>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Sentiment Analysis</h4>
                <p>
                  A score indicating the overall sentiment from the Reddit post,
                  ranging from -10 (extremely negative) to 10 (extremely
                  positive) and 0 - 3 (neutral).
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Post From Reddit</h4>
                <p>
                  The title and content of the Reddit post related to this
                  stock, along with top comments from the Reddit community.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">NOTE</h4>
                <p>
                  For some stocks, some or all of the data may not be available.
                  <li>
                    if the sentiment is 0, it means the sentiment analysis was
                    unavailable or the post was neutral.
                  </li>
                  <li>
                    if the stock data like price is empty that no info on that
                    stock was found in the API.
                  </li>
                </p>
              </div>
            </div>
          </InfoPopup>

          {/* GPT Analysis Info Popup */}
          <InfoPopup
            isOpen={gptInfoOpen}
            onClose={() => setGptInfoOpen(false)}
            title="GPT Analysis Information"
          >
            <div className="space-y-4">
              <div>
                <h4 className="pt-2 font-bold">Overview</h4>
                <p>
                  A general summary of the stock's performance and position in
                  the market.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Market Sentiment</h4>
                <p>
                  Analysis of the overall emotional attitude toward the stock by
                  investors and the market as a whole.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Technical Analysis</h4>
                <p>
                  Evaluation based on price patterns, trading signals, and
                  various technical indicators. This focuses on historical price
                  movement and volume.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Fundamental Analysis</h4>
                <p>
                  Assessment of the company's financial health, business model,
                  and growth potential based on financial statements, market
                  position, and economic factors.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Prediction</h4>
                <p>
                  A forecast of the potential future price movement based on the
                  combined analysis.
                </p>
              </div>
              <div>
                <h4 className="pt-2 font-bold">Confidence Score</h4>
                <p>
                  A percentage indicating how confident the AI is in its
                  analysis and prediction. Higher scores suggest stronger
                  evidence supporting the prediction.
                </p>
              </div>
            </div>
          </InfoPopup>
          {/* time until */}
          <InfoPopup
            isOpen={stockUpdateInfoOpen}
            onClose={() => setStockUpdateInfoOpen(false)}
            title="Stock Update Information"
          >
            <div className="space-y-4">
              <div>
                <h4 className="pt-2 font-bold">Stock Updates</h4>
                <p>
                  The stock of the day is guaranteed to be updated at 12:00 a.m.
                  Eastern Time every day
                </p>
                <p>
                  If any user requests a refresh for the stock of the day, the
                  stock of the day will be updated with those stocks for
                  everyone
                </p>
                <p>
                  If any user logs on and the result is outdated or the time has
                  passed 12:00 a.m. Eastern Time the analysis will run again
                  but the old result will be shown immediately refresh the page
                  after a minute to get the new result
                </p>
              </div>
            </div>
          </InfoPopup>
          {/* info fro reddit analysi s */}
          <InfoPopup
            isOpen={redditanalysisInfoOpen}
            onClose={() => setRedditAnalysisInfoOpen(false)}
            title="Reddit Analysis Information"
          >
            <div className="space-y-4">
              <div>
                <h4 className="pt-2 font-bold">Overview</h4>
                <p>
                  The Reddit analysis is based on the sentiment of the Reddit
                  post and the top comments from the Reddit community. The posts
                  are divide into 3 categories: top, worst, and rising. which
                  are all based on there sentiment score.
                </p>
              </div>
            </div>
          </InfoPopup>
        </div>
      )}
    </div>
  );
}
